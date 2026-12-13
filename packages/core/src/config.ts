/**
 * SHARED CORE — the configuration contract every tenant must satisfy.
 * This is the 25–40% "configured" surface: values differ per tenant, the shape does not.
 */
import type { FeatureFlags, Role, TenantId, TenantMode } from "./types.ts";

export interface BandThresholds {
  A: number; // score >= A → Band A (High Evidence)
  B: number; // score >= B → Band B (Partial)
  C: number; // score >= C → Band C (Low Alignment); below → Band D
}

export interface ThemeTokens {
  brandName: string;
  productName: string;
  colorPrimary: string;
  colorPrimaryContrast: string;
  colorAccent: string;
  colorSurface: string;
  colorSurfaceAlt: string;
  colorBorder: string;
  colorText: string;
  colorTextMuted: string;
  radius: string;
  fontFamily: string;
  density: "comfortable" | "compact";
  logoGlyph: string;
}

export interface Persona {
  actorId: string;
  displayName: string;
  title: string;
  role: Role;
  podId?: string;
  claims: string[];
  stakeholderId?: string; // SH-x from the data room
}

export interface TenantConfig {
  tenantId: TenantId;
  idPrefix: string; // requisition id prefix, e.g. CB-REQ / SIL-DEM
  name: string;
  mode: TenantMode;
  segment: string;
  acvUsd: number;
  headline: string;
  theme: ThemeTokens;
  bands: BandThresholds;
  defaultFlags: FeatureFlags;
  personas: Persona[];
  pods?: { podId: string; label: string; retentionDays?: number; regime?: string }[];
  /** UI contract from the tenant's design system (Pragmati DS v2 or Silico DS v1 override). */
  ui: {
    designSystem: string; // e.g. PRG-DS-2026-v2.0 / SIL-DS-2026-v1.0
    dataTenant: string | null; // <html data-tenant> override layer; null = Pragmati base tokens
    shellLayout: "left_rail" | "top_nav";
    brandName: string;
    wordmark: string;
    subtext: string;
    showCoreHcmChrome: boolean;
    showRecruiterFinOps: boolean; // Silico: cost pills hidden from daily recruiters
  };
  /** Tenant-configured adapters (FEAT-07) — the core reads flags, never tenant ids. */
  features: {
    blindCvRedactor: boolean;
    multiPodLocking: boolean;
    benchSupply: boolean;
    agencyOwnership: boolean;
    qualitySignals: boolean;
    salaryApprovalFreeze: boolean;
    budgetCapPct: number | null; // block offers above budget × (1 + pct)
    itFeedHoursBeforeStart: number | null;
  };
  /** NDA alias dictionary for blind profiles: confidential client/employer names → safe aliases. */
  ndaAliases?: Record<string, string>;
  adapters: {
    llm: "mock" | "anthropic";
    hcm: "peoplecore" | "none";
    approval: "matrix_quorum" | "guest_client";
    handoff: "vn_paysync" | "bench_erp_webhook";
  };
  terminology: {
    requisition: string;
    shortlist: string;
    handoffCta: string;
    approvalTitle: string;
    stageLabels: Partial<Record<"sourced" | "screening" | "shortlisted" | "in_review" | "offer" | "hired" | "rejected" | "withdrawn", string>>;
    orgScope: string;
    candidatePool: string;
    reviewerRole: string;
    internalSupply: string;
    offers: string;
    handoffSystemName: string;
    heldMessage: string;
  };
  /** Hiring rules expressed as data, read by the shared core. */
  hiring: {
    requiresNationalId: boolean;
    requiresBranchCode: boolean;
    placementLocksCandidate: boolean; // placing withdraws active applications in other pods
  };
  kpis: {
    baselineLabel: string;
    baselineValue: number;
    targetValue: number;
    unit: string;
    lagging: string;
  };
  compliance: string[];
  costPerEvalTargetUsd: number;
  policy: {
    dataResidency: string;
    retentionDays: number;
    guestLinkTtlHours: number;
    guestAudience: "client_hiring_manager" | "risk_reviewer";
  };
  integration: {
    target: string;
    payrollLockHours?: number;
    webhookPath?: string;
    webhookSlaMs?: number;
    /** Bench-Allocation ERP nightly lock (ICT, "HH:MM-HH:MM"): syncs are queued, never dropped. */
    maintenanceWindowIct?: string;
  };
}
