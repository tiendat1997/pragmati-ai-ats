/**
 * SHARED CORE — domain model.
 * Every type here is tenant-agnostic. Tenant differences are expressed through
 * TenantConfig (packages/tenants) and port adapters (packages/adapters), never by
 * forking these types.
 */

export type TenantId = "carbon_bank" | "silico";
export type TenantMode = "hcm_coupled" | "standalone";
export type ConfidentialityTier = "standard" | "exec_band_L9";

export type Role =
  | "recruiter" // Carbon Bank RecOps (SH-6) / Silico pod recruiter (SH-8 team)
  | "hr_exec" // Carbon Bank HR director with hr_exec_comp_authorized (SH-5)
  | "branch_manager" // Carbon Bank approver
  | "risk_committee" // Carbon Bank approver
  | "external_guest"; // Silico foreign client hiring manager (token only)

export interface Actor {
  actorId: string; // pseudonymous id, never an email in telemetry
  displayName: string;
  tenantId: TenantId;
  role: Role;
  podId?: string; // Silico client pod scope
  claims: string[]; // e.g. ["hr_exec_comp_authorized"]
}

export interface SkillRequirement {
  skill: string; // canonical taxonomy key, e.g. "postgresql"
  weight: number; // 1 = nice-to-have, 2 = core, 3 = critical
  aliases?: string[];
}

export interface Requisition {
  requisitionId: string;
  tenantId: TenantId;
  code: string;
  title: string;
  titleLocal?: string; // Vietnamese title when relevant
  location: string;
  minYears: number;
  skills: SkillRequirement[];
  confidentialityTier: ConfidentialityTier;
  podId?: string; // standalone: client pod owning the demand
  hcmPositionId?: string; // hcm_coupled only — optional by design (fixes CLUE-1 NOT NULL FK)
  costCenter?: string;
  openings: number;
  status: "open" | "shortlisting" | "approval" | "offer" | "filled";
  createdAt: string;
  source: "workbench" | "erp_api";
  jdText: string;
}

export interface CvPage {
  page: number;
  text: string;
}

export interface Candidate {
  candidateId: string;
  tenantId: TenantId;
  requisitionIds: string[];
  fullName: string; // PII — never leaves the tenant boundary unmasked
  headline: string;
  yearsExperience: number;
  location: string;
  languages: string[];
  podId?: string;
  exclusivityLock?: boolean; // Silico: candidate locked to one client pod
  confidentialityTier: ConfidentialityTier;
  source: "upload" | "linkedin" | "topdev" | "itviec" | "referral";
  pages: CvPage[]; // full multi-page CV (no 4,096-char slice)
  appliedAt: string;
}

export type ConfidenceBand = "A" | "B" | "C" | "D";

export interface EvidenceItem {
  claim: string; // 3-part provenance rule: claim
  skill: string;
  page: number; // source span
  charStart: number;
  charEnd: number;
  snippet: string;
}

export type ScoringPath = "llm_rerank" | "cache" | "deterministic_prefilter" | "deterministic_fallback";

export interface GuardrailHit {
  type:
    | "pii_redacted"
    | "prompt_injection_neutralized"
    | "rubric_validation_failed"
    | "cost_cap_enforced"
    | "rbac_prefilter"
    | "circuit_open"
    | "kill_switch"
    | "llm_timeout"
    | "partial_extraction";
  detail: string;
  count?: number;
}

export interface Evaluation {
  evaluationId: string;
  runId: string;
  tenantId: TenantId;
  requisitionId: string;
  candidateId: string;
  score: number; // 0..1
  band: ConfidenceBand;
  bandLabel: string;
  path: ScoringPath;
  modelVersion: string;
  promptHash: string;
  contentHash: string;
  matched: EvidenceItem[];
  missing: string[]; // counter-evidence / missing signals
  extraction: { pagesParsed: number; pagesTotal: number; chars: number; truncated: boolean };
  guardrails: GuardrailHit[];
  costUsd: number;
  latencyMs: number;
  requiresHumanAction: string; // HITL gate text
  createdAt: string;
  decision?: { status: "shortlisted" | "hold" | "rejected"; by: string; reason?: string; at: string };
}

export interface FeatureFlags {
  ai_screening_enabled: boolean; // per-tenant kill switch
  simulate_llm_outage: boolean; // chaos toggle → deterministic fallback
  simulate_payroll_lock: boolean; // Carbon Bank: VN-PaySync 48h lock
  guest_review_enabled: boolean;
  llm_rerank_top_k: number;
  daily_ai_budget_usd: number;
}

export interface TelemetryEvent {
  eventId: string;
  schemaVersion: "1.0";
  name: string;
  tenantId: TenantId;
  at: string;
  actorRole: Role | "system";
  surface: "workbench" | "guest_portal" | "api" | "worker" | "inspector";
  properties: Record<string, string | number | boolean | null>;
  metric?: "time_to_shortlist" | "cost_per_eval" | "cache_hit_rate" | "guardrail" | "approval_cycle" | "handoff_latency" | "adoption" | "trust";
}

export interface ApprovalVote {
  requisitionId: string;
  candidateId: string;
  tenantId: TenantId;
  node: string; // "branch_manager" | "risk_committee" | "client_hiring_manager"
  decision: "approved" | "rejected";
  actor: string;
  justification?: string;
  decisionHash: string;
  at: string;
}

export interface HandoffRecord {
  handoffId: string;
  tenantId: TenantId;
  requisitionId: string;
  candidateId: string;
  target: "vn_paysync" | "bench_erp";
  status: "delivered" | "deferred_payroll_lock" | "failed";
  latencyMs: number;
  detail: string;
  signature?: string;
  at: string;
}
