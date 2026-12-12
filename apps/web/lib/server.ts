import "server-only";
import { NextResponse } from "next/server";
import { resolveAdapters } from "@pragmati/adapters";
import type { TelemetryEvent, TenantConfig, TenantId } from "@pragmati/core";
import { makeEvent, sha256 } from "@pragmati/core";
import { ensureSeeded, getRepo, type Repo } from "@pragmati/db";

/** Repository with the database initialised and seeded (once per process). */
export async function repo(): Promise<Repo> {
  const r = getRepo();
  await ensureSeeded(r);
  return r;
}

/**
 * HMAC secrets. Prefer explicit env vars; otherwise derive from the (private) MONGODB_URI so a
 * deployment never signs with a constant that is public in the repo.
 */
function derived(label: string, explicit?: string) {
  if (explicit) return explicit;
  if (process.env.MONGODB_URI) return sha256(`pragmati-${label}:${process.env.MONGODB_URI}`);
  return `dev-only-${label}-secret-change-me`;
}
export const signingSecret = () => derived("signing", process.env.APP_SIGNING_SECRET);
export const sessionSecret = () => derived("session", process.env.AUTH_SECRET || process.env.APP_SIGNING_SECRET);
export const erpApiSecret = () => derived("erp-api", process.env.ERP_API_SECRET);

export function adaptersFor(cfg: TenantConfig) {
  return resolveAdapters(cfg, { anthropicKey: process.env.ANTHROPIC_API_KEY, anthropicModel: process.env.ANTHROPIC_MODEL });
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function handle<T extends unknown[]>(fn: (...args: T) => Promise<Response>) {
  return async (...args: T): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
  };
}

export async function emit(r: Repo, tenantId: TenantId, name: string, props: TelemetryEvent["properties"], opts: Parameters<typeof makeEvent>[3] = {}) {
  const e = makeEvent(name, tenantId, props, opts);
  await r.appendEvents([e]);
  return e;
}
