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
  | "platform_admin" // Pragmati FDE / platform operator — no candidate data access
  | "tenant_admin" // client talent admin: users, settings, full workflow
  | "recruiter" // Carbon Bank RecOps (SH-6) / Silico pod recruiter (SH-8 team)
  | "hr_exec" // read-only HR executive
  | "hiring_manager" // generic hiring manager approver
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
  status: "open" | "on_hold" | "filled" | "closed";
  createdAt: string;
  updatedAt?: string;
  source: "workbench" | "erp_api";
  jdText: string;
  ownerId?: string;
  branchCode?: string;
  externalRef?: string; // ERP demand id (idempotency for API intake)
  /** Approved monthly budget for the role (VND). Offers above budget × (1 + cap) are blocked. */
  budgetMonthlyVnd?: number | null;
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
  source: "upload" | "linkedin" | "topdev" | "itviec" | "referral" | "manual" | "csv";
  pages: CvPage[]; // full multi-page CV (no 4,096-char slice)
  appliedAt: string;
  email?: string | null;
  phone?: string | null;
  emailNorm?: string | null;
  phoneNorm?: string | null;
  skills?: string[];
  consent?: { status: "verified" | "board_export_unverified"; at?: string };
  availability?: "available" | "placed";
  sources?: { board: string; ref: string; at: string }[];
  /** Supply channel (Silico: internal bench roll-offs vs external direct vs headhunter agency). */
  supply?: {
    type: "internal_bench" | "external_direct" | "external_agency";
    rolloffDate?: string | null; // bench engineers rolling off a client assignment
    agency?: { name: string; ownedUntil: string; submittedAt: string } | null; // 180-day fee-protection window
  };
  /** CV-INGEST coverage: exact page/char coverage so truncation or scanned pages are visible, never silent. */
  extraction?: { pagesTotal: number; pagesWithText: number; chars: number; status: "full" | "partial_scanned" | "needs_ocr"; blankPages: number[] };
  /** Quality-of-shortlist signals recorded by recruiters (Codility test, English readiness rubric). */
  quality?: {
    codility?: { score: number; pass: boolean; at: string } | null;
    english?: "A2" | "B1" | "B2" | "C1" | "C2" | null;
  };
  createdBy?: string;
  updatedAt?: string;
}

export interface User {
  userId: string;
  tenantId: TenantId | null; // null = Pragmati platform staff
  email: string;
  name: string;
  title?: string;
  role: Role;
  podId?: string;
  claims: string[];
  passwordHash: string;
  sessionVersion: number;
  active: boolean;
  failedLogins: number;
  lockedUntil?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
  createdBy?: string;
}

export type PublicUser = Omit<User, "passwordHash">;

export interface StageChange {
  from: string | null;
  to: string;
  by: string;
  at: string;
  reasonCode?: string | null;
  note?: string | null;
}

export interface Application {
  applicationId: string;
  tenantId: TenantId;
  requisitionId: string;
  candidateId: string;
  podId?: string;
  stage: "sourced" | "screening" | "shortlisted" | "in_review" | "offer" | "hired" | "rejected" | "withdrawn";
  history: StageChange[];
  evaluationId?: string;
  score?: number;
  band?: ConfidenceBand;
  aiTag?: "priority" | null;
  /** Client asked to keep the candidate in the pool (guest "Hold") — no vote cast. */
  clientHold?: { at: string; comment: string | null } | null;
  /** Offer terms submitted for approval (HCM tenants). Changing them after sign-off re-opens approval. */
  proposedSalary?: number | null;
  approvedSalary?: number | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  withdrawnReason?: string | null;
}

export interface Note {
  noteId: string;
  tenantId: TenantId;
  candidateId: string;
  podId?: string | null; // pod-private when set
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface Offer {
  offerId: string;
  tenantId: TenantId;
  applicationId: string;
  candidateId: string;
  requisitionId: string;
  podId?: string;
  startDate: string;
  salary?: number | null;
  itFeedAt?: string | null; // Core Banking IT provisioning feed (48h before start)
  nationalId?: string | null; // sent only to the HCM adapter; masked everywhere else
  branchCode?: string | null;
  status: "rejected" | "held" | "delivered" | "failed" | "cancelled";
  heldReason?: "payroll_lock" | "erp_maintenance" | null;
  errors: string[];
  attempts: number;
  lastHandoff?: HandoffRecord | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImportJob {
  jobId: string;
  tenantId: TenantId;
  podId?: string;
  source: string;
  filename: string;
  idempotencyKey: string;
  total: number;
  created: number;
  merged: number;
  needsReview: { rowNumber: number; reason: string; raw: Record<string, unknown> }[];
  requisitionId?: string | null;
  createdBy: string;
  createdAt: string;
  durationMs: number;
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
  round?: number;
  applicationId?: string;
  comment?: string;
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
  status: "delivered" | "deferred_payroll_lock" | "deferred_maintenance" | "failed";
  latencyMs: number;
  detail: string;
  signature?: string;
  at: string;
}
