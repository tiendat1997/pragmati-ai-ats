/**
 * SHARED CORE — Guardrail #4: FinOps token/cost cap (protects the ≥65% gross-margin floor).
 * Baseline: $4.12/run uncached frontier calls. Target: ≤ $0.08 per evaluation.
 * Levers: content-hash cache ($0), Tier-1 deterministic pre-filter ($0), LLM only on top-K.
 */

export const PRICING = {
  // Blended compact-model pricing assumption (USD per 1M tokens). Documented in SRS §9.
  inputPerMTok: 1.0,
  outputPerMTok: 5.0,
};

/** Unified FinOps ladder (Clean Data Room v2.0 §1.1 / §5.3). */
export const FINOPS_LADDER = {
  actualPerRunUsd: 4.12,
  cachedPerEvalUsd: 0.08, // ≤ $0.08/eval cached ($0.074 target)
  cachedPerEvalTargetUsd: 0.074,
  dealDeskGatePerRunUsd: 0.12, // ≤ $0.12/run lifts the Q3 GA hold
  coldBatchCeilingUsd: 0.4, // ≤ $0.35–0.40 initial cold batch (120 CVs)
};

export const BASELINE = {
  costPerRunUsd: 4.12,
  costPerEvalTargetUsd: 0.08,
  p95Ms: 2380,
  p99Ms: 6840,
  timeToShortlistHours: 120, // Silico: 5 days
  timeToOfferDays: 46, // Carbon Bank
};

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function llmCostUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1e6) * PRICING.inputPerMTok + (outputTokens / 1e6) * PRICING.outputPerMTok;
}

export interface BudgetState {
  spentTodayUsd: number;
  dailyBudgetUsd: number;
}

export function canSpend(state: BudgetState, nextCostUsd: number): boolean {
  return state.spentTodayUsd + nextCostUsd <= state.dailyBudgetUsd;
}
