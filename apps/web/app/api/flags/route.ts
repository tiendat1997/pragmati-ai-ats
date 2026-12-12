import { NextResponse } from "next/server";
import { breakerFor, type FeatureFlags } from "@pragmati/core";
import { TENANTS, isTenantId } from "@pragmati/tenants";
import { z } from "zod";
import { HttpError, emit, handle, store } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/flags — flags for every tenant (the Inspector shows both side-by-side). */
export const GET = handle(async () => {
  const s = await store();
  const entries = await Promise.all(
    Object.keys(TENANTS).map(async (t) => [t, { flags: await s.getFlags(t as never), circuit: breakerFor(t).state() }] as const),
  );
  return NextResponse.json({ tenants: Object.fromEntries(entries) });
});

const Patch = z.object({
  tenantId: z.string(),
  actorId: z.string().default("inspector"),
  patch: z
    .object({
      ai_screening_enabled: z.boolean(),
      simulate_llm_outage: z.boolean(),
      simulate_payroll_lock: z.boolean(),
      guest_review_enabled: z.boolean(),
      llm_rerank_top_k: z.number().int().min(0).max(25),
      daily_ai_budget_usd: z.number().min(0).max(1000),
    })
    .partial(),
  clearCache: z.boolean().optional(),
});

/** PATCH /api/flags — per-tenant kill-switch & chaos controls. Flipping one tenant never affects another. */
export const PATCH = handle(async (req: Request) => {
  const b = Patch.safeParse(await req.json().catch(() => ({})));
  if (!b.success || !isTenantId(b.data.tenantId)) throw new HttpError(400, "Body must be { tenantId, patch }");
  const tenantId = b.data.tenantId;
  const s = await store();
  const before = await s.getFlags(tenantId);
  const flags: FeatureFlags = await s.setFlags(tenantId, b.data.patch);
  if (b.data.patch.simulate_llm_outage === false || b.data.patch.ai_screening_enabled === true) breakerFor(tenantId).reset();
  if (b.data.clearCache) await s.cacheClear(tenantId);
  const changed = Object.keys(b.data.patch).filter((k) => before[k as keyof FeatureFlags] !== flags[k as keyof FeatureFlags]);
  const events = [];
  for (const k of changed) {
    events.push(await emit(s, tenantId, "feature_flag_changed", { flag: k, from: String(before[k as keyof FeatureFlags]), to: String(flags[k as keyof FeatureFlags]) }, { surface: "inspector", metric: "guardrail" }));
    await s.audit({ tenantId, actorId: b.data.actorId, role: "admin", action: "FLAG_CHANGED", target: k, detail: `${before[k as keyof FeatureFlags]} → ${flags[k as keyof FeatureFlags]}` });
  }
  return NextResponse.json({ tenantId, flags, circuit: breakerFor(tenantId).state(), events });
});
