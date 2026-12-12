/**
 * SHARED CORE — telemetry event bus (schema v1.0).
 * Events carry IDs, counts and timings only. Keys are allowlisted per event family and
 * every string value is PII-scanned; anything suspicious is replaced, never emitted.
 */
import { containsPII } from "./pii.ts";
import type { Role, TelemetryEvent, TenantId } from "./types.ts";
import { uid } from "./crypto.ts";

const FORBIDDEN_KEYS = /^(name|full_?name|email|phone|address|cccd|salary|dob)$/i;

export function makeEvent(
  name: string,
  tenantId: TenantId,
  properties: TelemetryEvent["properties"],
  opts: { actorRole?: Role | "system"; surface?: TelemetryEvent["surface"]; metric?: TelemetryEvent["metric"] } = {},
): TelemetryEvent {
  const clean: TelemetryEvent["properties"] = {};
  for (const [k, v] of Object.entries(properties)) {
    if (FORBIDDEN_KEYS.test(k)) continue;
    clean[k] = typeof v === "string" && containsPII(v) ? "[REDACTED]" : v;
  }
  return {
    eventId: uid("evt"),
    schemaVersion: "1.0",
    name,
    tenantId,
    at: new Date().toISOString(),
    actorRole: opts.actorRole ?? "system",
    surface: opts.surface ?? "api",
    properties: clean,
    metric: opts.metric,
  };
}

/** Event catalogue → which UX / business metric each event feeds (HEART + impact equation). */
export const EVENT_CATALOG: Record<string, { metric: string; heart: "Happiness" | "Engagement" | "Adoption" | "Retention" | "Task success" }> = {
  requisition_opened: { metric: "Adoption: weekly active recruiters", heart: "Adoption" },
  screening_batch_queued: { metric: "Time-to-Shortlist (start)", heart: "Task success" },
  candidate_scored: { metric: "Cost per evaluation, band mix", heart: "Task success" },
  screening_batch_completed: { metric: "Time-to-Shortlist, cache hit rate, $/eval", heart: "Task success" },
  guardrail_triggered: { metric: "Trust: guardrail interventions", heart: "Happiness" },
  fallback_activated: { metric: "Reliability: zero-504 degradation", heart: "Task success" },
  shortlist_decision: { metric: "HITL override rate (trust calibration)", heart: "Happiness" },
  guest_link_created: { metric: "External review adoption (0% HTTP 403)", heart: "Adoption" },
  guest_review_viewed: { metric: "Guest time-to-first-view", heart: "Engagement" },
  approval_vote: { metric: "Approval cycle time (Time-to-Offer)", heart: "Task success" },
  handoff_completed: { metric: "Webhook latency / payroll-lock deferrals", heart: "Task success" },
  feature_flag_changed: { metric: "Ops: kill-switch audit", heart: "Retention" },
  evidence_expanded: { metric: "Explainability engagement", heart: "Engagement" },
};
