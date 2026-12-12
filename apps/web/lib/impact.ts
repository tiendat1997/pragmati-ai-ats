import "server-only";
import { BASELINE, marginUplift, type TenantConfig } from "@pragmati/core";
import type { Store } from "@pragmati/db";

/** Impact metrics computed from stored telemetry at read time (no separate metrics table to drift). */
export async function computeImpact(s: Store, cfg: TenantConfig) {
  const events = await s.listEvents(cfg.tenantId, 2000);
  const by = (n: string) => events.filter((e) => e.name === n);
  const runs = by("screening_batch_completed");
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const evaluated = runs.reduce((a, e) => a + num(e.properties.evaluated), 0);
  const cost = runs.reduce((a, e) => a + num(e.properties.cost_usd), 0);
  const llm = runs.reduce((a, e) => a + num(e.properties.llm_calls), 0);
  const cache = runs.reduce((a, e) => a + num(e.properties.cache_hits), 0);
  const durations = runs.map((e) => num(e.properties.duration_ms)).sort((a, b) => a - b);
  const p95 = durations.length ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] : null;
  const acks = by("screening_batch_queued").map((e) => num(e.properties.ack_ms));
  const guardrails = by("guardrail_triggered");
  const gCount: Record<string, number> = {};
  guardrails.forEach((e) => (gCount[String(e.properties.guardrail)] = (gCount[String(e.properties.guardrail)] ?? 0) + 1));
  const handoffs = by("handoff_completed");
  const guestViews = by("guest_review_viewed");
  const decisions = by("shortlist_decision");
  const overrides = decisions.filter((e) => e.properties.override === true).length;
  const avgCostPerRun = runs.length ? cost / runs.length : null;
  return {
    tenantId: cfg.tenantId,
    runs: runs.length,
    evaluated,
    costUsd: Math.round(cost * 10000) / 10000,
    costPerEvalUsd: evaluated ? Math.round((cost / evaluated) * 100000) / 100000 : null,
    costPerRunUsd: avgCostPerRun !== null ? Math.round(avgCostPerRun * 10000) / 10000 : null,
    baselineCostPerRunUsd: BASELINE.costPerRunUsd,
    llmCalls: llm,
    cacheHits: cache,
    cacheHitRate: llm + cache ? Math.round((cache / (llm + cache)) * 1000) / 10 : null,
    screeningP95Ms: p95,
    ackMaxMs: acks.length ? Math.max(...acks) : null,
    fallbacks: by("fallback_activated").length,
    guardrails: gCount,
    guestViews: guestViews.length,
    guest403s: guestViews.filter((e) => e.properties.http_status === 403).length,
    approvals: by("approval_vote").length,
    handoffs: handoffs.map((e) => ({ status: e.properties.status, latencyMs: e.properties.latency_ms, target: e.properties.target })),
    decisions: decisions.length,
    overrideRate: decisions.length ? Math.round((overrides / decisions.length) * 1000) / 10 : null,
    margin: marginUplift(cfg.tenantId, Math.max(avgCostPerRun ?? 0.08, 0.0001)),
    marginAtTarget: marginUplift(cfg.tenantId),
  };
}
