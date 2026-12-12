import "server-only";
import { BASELINE, marginUplift, type TenantConfig } from "@pragmati/core";
import type { Repo } from "@pragmati/db";

/** Impact metrics computed at read time from stored telemetry (no separate metrics table to drift). */
export async function computeImpact(r: Repo, cfg: TenantConfig) {
  const events = await r.listEvents(cfg.tenantId, 3000);
  const by = (n: string) => events.filter((e) => e.name === n);
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const runs = by("screening_batch_completed");
  const evaluated = runs.reduce((a, e) => a + num(e.properties.evaluated), 0);
  const cost = runs.reduce((a, e) => a + num(e.properties.cost_usd), 0);
  const llm = runs.reduce((a, e) => a + num(e.properties.llm_calls), 0);
  const cache = runs.reduce((a, e) => a + num(e.properties.cache_hits), 0);
  const durations = runs.map((e) => num(e.properties.duration_ms)).sort((a, b) => a - b);
  const p95 = durations.length ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] : null;
  const acks = by("screening_batch_queued").map((e) => num(e.properties.ack_ms));
  const gCount: Record<string, number> = {};
  by("guardrail_triggered").forEach((e) => (gCount[String(e.properties.guardrail)] = (gCount[String(e.properties.guardrail)] ?? 0) + 1));
  const moves = by("stage_changed");
  const overrides = moves.filter((e) => e.properties.override === true).length;
  const shortlistMoves = moves.filter((e) => e.properties.to === "shortlisted").length;
  const handoffs = [...by("handoff_sent"), ...by("handoff_held"), ...by("handoff_failed")];
  const guestViews = by("guest_review_viewed");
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
    handoffs: handoffs.map((e) => ({ status: e.name.replace("handoff_", ""), latencyMs: num(e.properties.latency_ms), target: String(e.properties.target) })),
    decisions: moves.length,
    overrideRate: shortlistMoves ? Math.round((overrides / shortlistMoves) * 1000) / 10 : null,
    logins: by("user_login").length,
    margin: marginUplift(cfg.tenantId, Math.max(avgCostPerRun ?? 0.08, 0.0001)),
    marginAtTarget: marginUplift(cfg.tenantId),
  };
}
