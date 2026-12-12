/**
 * Persistence port. Two implementations with identical behaviour:
 *  - MongoStore  (MONGODB_URI set)  — production / Vercel + MongoDB Atlas
 *  - MemoryStore (no URI)           — zero-config demo, CI, and graceful degradation
 * Tenant isolation is enforced in every query: no method reads across tenants.
 */
import type {
  ApprovalVote,
  Candidate,
  CachedScore,
  Evaluation,
  FeatureFlags,
  HandoffRecord,
  Requisition,
  TelemetryEvent,
  TenantId,
} from "@pragmati/core";

export interface AuditEntry {
  auditId: string;
  tenantId: TenantId;
  at: string;
  actorId: string;
  role: string;
  action: string;
  target: string;
  detail: string;
  hash: string; // hash-chained to the previous entry for tamper evidence
}

export interface Store {
  readonly kind: "mongodb" | "memory";
  ensureSeed(): Promise<void>;
  reset(): Promise<void>;

  listRequisitions(tenantId: TenantId): Promise<Requisition[]>;
  getRequisition(tenantId: TenantId, requisitionId: string): Promise<Requisition | null>;
  listCandidatesForRequisition(tenantId: TenantId, requisitionId: string): Promise<Candidate[]>;
  getCandidates(tenantId: TenantId, ids: string[]): Promise<Candidate[]>;

  saveEvaluations(evals: Evaluation[]): Promise<void>;
  listEvaluations(tenantId: TenantId, requisitionId: string): Promise<Evaluation[]>;
  setDecision(tenantId: TenantId, evaluationId: string, decision: NonNullable<Evaluation["decision"]>): Promise<Evaluation | null>;
  spentTodayUsd(tenantId: TenantId): Promise<number>;

  cacheGet(key: string): Promise<CachedScore | null>;
  cacheSet(key: string, v: CachedScore): Promise<void>;
  cacheClear(tenantId?: TenantId): Promise<void>;

  getFlags(tenantId: TenantId): Promise<FeatureFlags>;
  setFlags(tenantId: TenantId, patch: Partial<FeatureFlags>): Promise<FeatureFlags>;

  appendEvents(events: TelemetryEvent[]): Promise<void>;
  listEvents(tenantId: TenantId, limit?: number): Promise<TelemetryEvent[]>;

  addVote(v: ApprovalVote): Promise<void>;
  listVotes(tenantId: TenantId, requisitionId: string): Promise<ApprovalVote[]>;

  addHandoff(h: HandoffRecord): Promise<void>;
  listHandoffs(tenantId: TenantId): Promise<HandoffRecord[]>;

  audit(e: Omit<AuditEntry, "auditId" | "hash" | "at">): Promise<AuditEntry>;
  listAudit(tenantId: TenantId, limit?: number): Promise<AuditEntry[]>;
}
