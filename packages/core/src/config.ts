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
  pods?: { podId: string; label: string }[];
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
  };
}
