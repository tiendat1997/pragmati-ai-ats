/**
 * SHARED CORE — Mathematical Impact Statement model.
 *   Technical intervention → Δ leading product/UX metric → Δ lagging business KPI
 * Inputs are data-room baselines; "modeled" values are explicit assumptions to validate in pilot.
 */

export interface MarginInputs {
  monthlyRevenueUsd: number;
  monthlyRuns: number;
  aiCostPerRunUsd: number;
  infraUsd: number;
  supportUsd: number;
}

export function grossMarginPct(i: MarginInputs): number {
  const cogs = i.monthlyRuns * i.aiCostPerRunUsd + i.infraUsd + i.supportUsd;
  return Math.round(((i.monthlyRevenueUsd - cogs) / i.monthlyRevenueUsd) * 1000) / 10;
}

/** Data-room tenant rows closest to each pilot (5.3_tenant_finops_costs.csv). */
export const MARGIN_BASELINES: Record<"carbon_bank" | "silico", MarginInputs & { ref: string }> = {
  carbon_bank: { ref: "TEN-301 (Strategic Regulated)", monthlyRevenueUsd: 23750, monthlyRuns: 950, aiCostPerRunUsd: 4.12, infraUsd: 2450, supportUsd: 3875 },
  silico: { ref: "TEN-302 (High-Velocity)", monthlyRevenueUsd: 11250, monthlyRuns: 1420, aiCostPerRunUsd: 4.12, infraUsd: 1280, supportUsd: 1938 },
};

/** A "run" = one requisition screening of ~100 CVs; top-K=20 LLM calls at ~$0.004 each, rest $0. */
export const TARGET_COST_PER_RUN_USD = 0.08;

export function marginUplift(tenant: "carbon_bank" | "silico", costPerRunUsd = TARGET_COST_PER_RUN_USD) {
  const b = MARGIN_BASELINES[tenant];
  return {
    ref: b.ref,
    before: grossMarginPct(b),
    after: grossMarginPct({ ...b, aiCostPerRunUsd: costPerRunUsd }),
    monthlyAiSavingsUsd: Math.round(b.monthlyRuns * (b.aiCostPerRunUsd - costPerRunUsd)),
  };
}

export const IMPACT_STATEMENTS = {
  silico: {
    intervention: "Async tiered screening (Tier-1 $0 pre-filter → LLM top-K re-rank → content-hash cache) + seat-less guest review links",
    leading: "Time-to-Shortlist 120h → < 4h; cost/eval $4.12 per run → ≤ $0.08 per run; guest-link HTTP 403 rate → 0%",
    lagging: "Recruiter capacity supports 180+ billable placements/quarter; standalone ATS gross margin 19.4% → ≥ 65%; $135K ACV land",
  },
  carbon_bank: {
    intervention: "Parallel matrix quorum (Branch + Risk) with 48h SLA escalation + payroll-lock-aware hand-off + evidence-cited screening",
    leading: "Approval cycle (offline .xlsm, 64% of reqs) → in-app; screening 10d → 2d; 0% HTTP 403 on reviewer links",
    lagging: "Time-to-Offer 46 → ≤ 24 days; $285K renewal defended; 310+ unbilled AM hrs/month reduced",
  },
};
