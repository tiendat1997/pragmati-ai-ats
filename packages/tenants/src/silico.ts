import type { TenantConfig } from "@pragmati/core/client";

/**
 * Silico — Pilot B: Standalone land motion (no PeopleCore).
 * 1,900 engineers · 180+ placements/quarter · $135K initial ACV · US/EU client-pod ring-fencing.
 * White-label theme: token values below are the single place to swap in the official
 * Silico Design System once released (Saturday clinic, Dec 12).
 */
export const silico: TenantConfig = {
  tenantId: "silico",
  idPrefix: "SIL-DEM",
  name: "Silico Offshore Engineering Hub",
  mode: "standalone",
  segment: "Standalone ATS (no Core HCM)",
  acvUsd: 135000,
  headline: "JD-to-shortlist in < 4 hours, shared with US/EU clients without a single HTTP 403.",
  theme: {
    brandName: "Silico",
    productName: "Silico Talent Delivery",
    colorPrimary: "#6D28D9",
    colorPrimaryContrast: "#FFFFFF",
    colorAccent: "#0F766E",
    colorSurface: "#FFFFFF",
    colorSurfaceAlt: "#F6F4FB",
    colorBorder: "#E2DDF0",
    colorText: "#17132B",
    colorTextMuted: "#5D5878",
    radius: "10px",
    fontFamily: "'Inter', 'Be Vietnam Pro', system-ui, sans-serif",
    density: "comfortable",
    logoGlyph: "S",
  },
  bands: { A: 0.8, B: 0.55, C: 0.3 },
  defaultFlags: {
    ai_screening_enabled: true,
    simulate_llm_outage: false,
    simulate_payroll_lock: false,
    guest_review_enabled: true,
    llm_rerank_top_k: 10,
    daily_ai_budget_usd: 40,
  },
  personas: [
    { actorId: "sil-pod-us-core", displayName: "Recruiter · Pod US Core", title: "Mai Truong's team (SH-8)", role: "recruiter", podId: "pod_us_core", claims: [], stakeholderId: "SH-8" },
    { actorId: "sil-pod-eu", displayName: "Recruiter · Pod EU InsurTech", title: "Mai Truong's team (SH-8)", role: "recruiter", podId: "pod_eu_insurtech", claims: [], stakeholderId: "SH-8" },
    { actorId: "sil-pod-us-saas", displayName: "Recruiter · Pod US SaaS", title: "Mai Truong's team (SH-8)", role: "recruiter", podId: "pod_us_saas", claims: [], stakeholderId: "SH-8" },
  ],
  pods: [
    { podId: "pod_us_core", label: "US FinTech Core" },
    { podId: "pod_eu_insurtech", label: "EU InsurTech" },
    { podId: "pod_us_saas", label: "US SaaS" },
  ],
  adapters: { llm: "mock", hcm: "none", approval: "guest_client", handoff: "bench_erp_webhook" },
  terminology: {
    requisition: "Client demand (Bench ERP)",
    shortlist: "Client shortlist",
    handoffCta: "Place on Bench ERP (webhook)",
    approvalTitle: "Client hiring-manager sign-off (guest link)",
    stageLabels: { in_review: "Client review", offer: "Client approved", hired: "Placed" },
    handoffSystemName: "Bench ERP",
    heldMessage: "Waiting for the Bench ERP to accept hand-offs again",
  },
  hiring: { requiresNationalId: false, requiresBranchCode: false, placementLocksCandidate: true },
  kpis: { baselineLabel: "Time-to-Shortlist", baselineValue: 120, targetValue: 4, unit: "hours", lagging: "180+ placements/quarter, $135K ACV" },
  compliance: ["US/EU client-pod ring-fencing", "GDPR Chapter V SCCs", "Anonymised external review"],
  costPerEvalTargetUsd: 0.08,
  policy: { dataResidency: "vn-hcm-1", retentionDays: 180, guestLinkTtlHours: 72, guestAudience: "client_hiring_manager" },
  integration: { target: "Bench-Allocation ERP", webhookPath: "/api/mock/bench-erp/webhook", webhookSlaMs: 500 },
};
