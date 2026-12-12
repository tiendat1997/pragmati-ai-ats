/**
 * SHARED CORE — ports (hexagonal architecture, FEAT-07 "Integration Mesh").
 * The core depends only on these interfaces. Tenant-specific behaviour lives in
 * packages/adapters and is selected by TenantConfig — the core never branches on tenant id.
 */
import type { Actor, ApprovalVote, Candidate, HandoffRecord, Requisition, TenantId } from "./types.ts";

export interface LlmRerankInput {
  requisition: Pick<Requisition, "title" | "skills" | "minYears">;
  /** Already PII-redacted, injection-sanitised, delimiter-wrapped CV text. */
  sanitizedCv: string;
  deterministicScore: number;
  candidateRef: string; // pseudonymous ref, never a name
}

export interface LlmRerankResult {
  raw: string; // raw model output — MUST pass rubric validation before use
  modelVersion: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface LlmPort {
  readonly name: string;
  rerank(input: LlmRerankInput, opts: { timeoutMs: number; forceFailure?: boolean }): Promise<LlmRerankResult>;
}

/** System-of-record lookups. hcm_coupled → PeopleCore; standalone → no-op. */
export interface HcmPort {
  readonly name: string;
  describePosition(req: Requisition): { label: string; costCenter?: string; budgetLedger?: string } | null;
}

export interface ApprovalNode {
  node: string;
  label: string;
  approverRole: string;
  slaHours: number;
}

/** Approval topology. Carbon Bank → parallel matrix quorum; Silico → guest client sign-off. */
export interface ApprovalPort {
  readonly name: string;
  nodes(req: Requisition): ApprovalNode[];
  isAuthorized(votes: ApprovalVote[], req: Requisition): { authorized: boolean; pending: string[]; rejectedBy?: string };
}

export interface HandoffContext {
  now: Date;
  payrollLockActive: boolean;
  signingSecret: string;
  webhookUrl?: string;
}

/** Post-offer hand-off. Carbon Bank → VN-PaySync (48h lock aware); Silico → Bench ERP webhook (<500ms). */
export interface HandoffPort {
  readonly name: string;
  readonly target: HandoffRecord["target"];
  handoff(args: { tenantId: TenantId; req: Requisition; candidate: Candidate; actor: Actor }, ctx: HandoffContext): Promise<HandoffRecord>;
}

export interface TenantAdapters {
  llm: LlmPort;
  hcm: HcmPort;
  approval: ApprovalPort;
  handoff: HandoffPort;
}
