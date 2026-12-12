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
