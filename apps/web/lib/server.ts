import "server-only";
import { NextResponse } from "next/server";
import { resolveAdapters } from "@pragmati/adapters";
import type { Actor, TelemetryEvent, TenantConfig, TenantId } from "@pragmati/core";
import { makeEvent, sha256 } from "@pragmati/core";
import { MemoryStore, getStore, type Store } from "@pragmati/db";
import { TENANTS, isTenantId } from "@pragmati/tenants";

const g = globalThis as unknown as { __pragmatiDegraded?: Store; __pragmatiSeeded?: boolean };

/**
 * Resilient store: if MongoDB is configured but unreachable, degrade to the in-memory store
 * instead of failing the demo (graceful degradation is a product requirement, not a hack).
 */
export async function store(): Promise<Store> {
  if (g.__pragmatiDegraded) return g.__pragmatiDegraded;
  const s = getStore();
  if (!g.__pragmatiSeeded) {
    try {
      await s.ensureSeed();
      g.__pragmatiSeeded = true;
    } catch (e) {
      console.error("[store] MongoDB unavailable, degrading to memory store:", (e as Error).message);
      g.__pragmatiDegraded = new MemoryStore();
      return g.__pragmatiDegraded;
    }
  }
  return s;
}

/**
 * HMAC secret for guest tokens & webhooks. Prefer APP_SIGNING_SECRET; otherwise derive one from the
 * (private) MONGODB_URI so a deployment never signs with a constant that is public in the repo.
 */
export const signingSecret = () =>
  process.env.APP_SIGNING_SECRET ||
  (process.env.MONGODB_URI ? sha256(`pragmati-signing:${process.env.MONGODB_URI}`) : "dev-only-signing-secret-change-me");

export function adaptersFor(cfg: TenantConfig) {
  return resolveAdapters(cfg, { anthropicKey: process.env.ANTHROPIC_API_KEY, anthropicModel: process.env.ANTHROPIC_MODEL });
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Prototype identity stub: the client picks a persona id; roles/claims/pods are resolved
 * SERVER-SIDE from tenant config (a client cannot grant itself hr_exec_comp_authorized).
 * Production: OIDC/SAML SSO claims map to the same Actor shape.
 */
export function resolveActor(req: Request): { actor: Actor; cfg: TenantConfig } {
  const url = new URL(req.url);
  const tenant = req.headers.get("x-tenant") ?? url.searchParams.get("tenant");
  if (!isTenantId(tenant)) throw new HttpError(401, "Missing or unknown tenant (x-tenant). There is never a default tenant.");
  const cfg = TENANTS[tenant];
  const personaId = req.headers.get("x-persona") ?? url.searchParams.get("persona") ?? cfg.personas[0].actorId;
  const p = cfg.personas.find((x) => x.actorId === personaId);
  if (!p) throw new HttpError(403, `Persona ${personaId} does not belong to tenant ${tenant}`);
  return { cfg, actor: { actorId: p.actorId, displayName: p.displayName, tenantId: cfg.tenantId, role: p.role, podId: p.podId, claims: p.claims } };
}

export function handle<T extends unknown[]>(fn: (...args: T) => Promise<Response>) {
  return async (...args: T): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Internal error", detail: (e as Error).message }, { status: 500 });
    }
  };
}

export async function emit(s: Store, tenantId: TenantId, name: string, props: TelemetryEvent["properties"], opts: Parameters<typeof makeEvent>[3] = {}) {
  const e = makeEvent(name, tenantId, props, opts);
  await s.appendEvents([e]);
  return e;
}

export function publicTenant(cfg: TenantConfig) {
  return cfg; // TenantConfig holds no secrets by design.
}
