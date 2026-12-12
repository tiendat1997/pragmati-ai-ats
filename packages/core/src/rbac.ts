/**
 * SHARED CORE — Guardrail #5: pre-retrieval RBAC / pod isolation.
 * Applied BEFORE scoring, so out-of-scope records never enter an LLM prompt
 * (fixes CLUE-3: exec_band_L9 salary bleed + cross-pod CV leakage).
 * Mirrors the MongoDB query filter in packages/db (defence in depth).
 */
import type { Actor, Candidate, Requisition } from "./types.ts";

export function canSeeTier(actor: Actor, tier: Candidate["confidentialityTier"]): boolean {
  return tier !== "exec_band_L9" || actor.claims.includes("hr_exec_comp_authorized");
}

export function canSeeCandidate(actor: Actor, c: Candidate): boolean {
  if (c.tenantId !== actor.tenantId) return false;
  if (!canSeeTier(actor, c.confidentialityTier)) return false;
  if (actor.podId && c.podId && c.podId !== actor.podId && c.exclusivityLock) return false;
  return true;
}

export function canSeeRequisition(actor: Actor, r: Requisition): boolean {
  if (r.tenantId !== actor.tenantId) return false;
  if (!canSeeTier(actor, r.confidentialityTier)) return false;
  if (actor.podId && r.podId && r.podId !== actor.podId) return false;
  return true;
}

/** Mongo filter equivalent — used by the data layer so the DB never returns out-of-scope docs. */
export function candidateScopeFilter(actor: Actor): Record<string, unknown> {
  const f: Record<string, unknown> = { tenantId: actor.tenantId };
  if (!actor.claims.includes("hr_exec_comp_authorized")) f.confidentialityTier = { $ne: "exec_band_L9" };
  if (actor.podId) f.$or = [{ podId: actor.podId }, { exclusivityLock: { $ne: true } }, { podId: { $exists: false } }];
  return f;
}

export function requisitionScopeFilter(actor: Actor): Record<string, unknown> {
  const f: Record<string, unknown> = { tenantId: actor.tenantId };
  if (!actor.claims.includes("hr_exec_comp_authorized")) f.confidentialityTier = { $ne: "exec_band_L9" };
  if (actor.podId) f.$or = [{ podId: actor.podId }, { podId: { $exists: false } }];
  return f;
}
