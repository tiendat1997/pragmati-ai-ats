import type { TenantConfig } from "@pragmati/core/client";

/**
 * Carbon Bank — Pilot A: Integrated Suite motion (hcm_coupled).
 * 3,400 employees · 42 branches · $285K renewal in 90 days · Decree 13 + SBV Circular 09.
 * Renders in the native Pragmati Design System (it lives inside the Pragmati workbench).
 */
export const carbonBank: TenantConfig = {
  tenantId: "carbon_bank",
  idPrefix: "CB-REQ",
  name: "Carbon Bank Vietnam",
  mode: "hcm_coupled",
  segment: "Strategic Regulated & High-Velocity",
  acvUsd: 285000,
  headline: "Cut Time-to-Offer from 46 to ≤ 24 days without breaking SBV audit or the VN-PaySync lock.",
  theme: {
    brandName: "Pragmati",
    productName: "TalentFlow AI · Workbench",
    colorPrimary: "#1E40AF",
    colorPrimaryContrast: "#FFFFFF",
    colorAccent: "#0E7490",
    colorSurface: "#FFFFFF",
    colorSurfaceAlt: "#F4F6FA",
    colorBorder: "#D9DEE8",
    colorText: "#0F172A",
    colorTextMuted: "#526079",
    radius: "6px",
    fontFamily: "'Inter', 'Be Vietnam Pro', system-ui, sans-serif",
    density: "compact", // Citrix VDI 1366x768
    logoGlyph: "P",
  },
  bands: { A: 0.8, B: 0.55, C: 0.3 },
  defaultFlags: {
    ai_screening_enabled: true,
    simulate_llm_outage: false,
    simulate_payroll_lock: false,
    guest_review_enabled: true,
    llm_rerank_top_k: 8,
    daily_ai_budget_usd: 25,
  },
  personas: [
    { actorId: "cb-sh6", displayName: "Khanh Bui", title: "Lead Recruitment Ops (SH-6)", role: "recruiter", claims: [], stakeholderId: "SH-6" },
    { actorId: "cb-sh5", displayName: "Thao Vu", title: "Director Talent & HR Ops (SH-5)", role: "hr_exec", claims: ["hr_exec_comp_authorized"], stakeholderId: "SH-5" },
    { actorId: "cb-bm01", displayName: "Branch Director D1", title: "Branch Manager approver", role: "branch_manager", claims: [] },
    { actorId: "cb-risk", displayName: "Operational Risk Committee", title: "Risk Committee approver", role: "risk_committee", claims: [] },
  ],
  adapters: { llm: "mock", hcm: "peoplecore", approval: "matrix_quorum", handoff: "vn_paysync" },
  terminology: {
    requisition: "Requisitions (PeopleCore-linked)",
    shortlist: "Priority Shortlist",
    handoffCta: "Send to VN-PaySync onboarding",
    approvalTitle: "Matrix approval — Branch + Risk Committee (parallel)",
    stageLabels: { in_review: "Matrix approval", offer: "Offer", hired: "Hired" },
    handoffSystemName: "PeopleCore / VN-PaySync",
    heldMessage: "Held: VN-PaySync 48h payroll lock — released automatically when the lock lifts",
  },
  hiring: { requiresNationalId: true, requiresBranchCode: true, placementLocksCandidate: false },
  kpis: { baselineLabel: "Time-to-Offer", baselineValue: 46, targetValue: 24, unit: "days", lagging: "$285K renewal defended" },
  compliance: ["Vietnam Decree 13 (PDPA)", "SBV Circular 09", "VN-PaySync 48h payroll lock", "exec_band_L9 isolation"],
  costPerEvalTargetUsd: 0.08,
  policy: { dataResidency: "vn-hcm-1", retentionDays: 365, guestLinkTtlHours: 48, guestAudience: "risk_reviewer" },
  integration: { target: "VN-PaySync (SFTP batch)", payrollLockHours: 48 },
};
