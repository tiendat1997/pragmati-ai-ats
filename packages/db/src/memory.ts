import type { ApprovalVote, CachedScore, Candidate, Evaluation, FeatureFlags, HandoffRecord, Requisition, TelemetryEvent, TenantId } from "@pragmati/core";
import { sha256, uid } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { REQUISITIONS, buildCandidates } from "./seed.ts";
import type { AuditEntry, Store } from "./store.ts";

interface State {
  requisitions: Requisition[];
  candidates: Candidate[];
  evaluations: Evaluation[];
  cache: Map<string, CachedScore & { tenantId?: string }>;
  flags: Map<TenantId, FeatureFlags>;
  events: TelemetryEvent[];
  votes: ApprovalVote[];
  handoffs: HandoffRecord[];
  audit: AuditEntry[];
}

const fresh = (): State => ({
  requisitions: structuredClone(REQUISITIONS),
  candidates: buildCandidates(),
  evaluations: [],
  cache: new Map(),
  flags: new Map(),
  events: [],
  votes: [],
  handoffs: [],
  audit: [],
});

const g = globalThis as unknown as { __pragmatiMem?: State };

export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private get s(): State {
    return (g.__pragmatiMem ??= fresh());
  }
  async ensureSeed() {
    void this.s;
  }
  async reset() {
    g.__pragmatiMem = fresh();
  }
  async listRequisitions(tenantId: TenantId) {
    return this.s.requisitions.filter((r) => r.tenantId === tenantId);
  }
  async getRequisition(tenantId: TenantId, id: string) {
    return this.s.requisitions.find((r) => r.tenantId === tenantId && r.requisitionId === id) ?? null;
  }
  async listCandidatesForRequisition(tenantId: TenantId, requisitionId: string) {
    return this.s.candidates.filter((c) => c.tenantId === tenantId && c.requisitionIds.includes(requisitionId));
  }
  async getCandidates(tenantId: TenantId, ids: string[]) {
    return this.s.candidates.filter((c) => c.tenantId === tenantId && ids.includes(c.candidateId));
  }
  async saveEvaluations(evals: Evaluation[]) {
    this.s.evaluations.push(...evals);
  }
  async listEvaluations(tenantId: TenantId, requisitionId: string) {
    const latest = new Map<string, Evaluation>();
    for (const e of this.s.evaluations) if (e.tenantId === tenantId && e.requisitionId === requisitionId) latest.set(e.candidateId, e);
    return [...latest.values()];
  }
  async setDecision(tenantId: TenantId, evaluationId: string, decision: NonNullable<Evaluation["decision"]>) {
    const e = this.s.evaluations.find((x) => x.tenantId === tenantId && x.evaluationId === evaluationId);
    if (!e) return null;
    e.decision = decision;
    return e;
  }
  async spentTodayUsd(tenantId: TenantId) {
    const day = new Date().toISOString().slice(0, 10);
    return this.s.evaluations.filter((e) => e.tenantId === tenantId && e.createdAt.startsWith(day)).reduce((s, e) => s + e.costUsd, 0);
  }
  async cacheGet(key: string) {
    return this.s.cache.get(key) ?? null;
  }
  async cacheSet(key: string, v: CachedScore) {
    this.s.cache.set(key, v);
  }
  async cacheClear() {
    this.s.cache.clear();
  }
  async getFlags(tenantId: TenantId) {
    return this.s.flags.get(tenantId) ?? { ...TENANTS[tenantId].defaultFlags };
  }
  async setFlags(tenantId: TenantId, patch: Partial<FeatureFlags>) {
    const next = { ...(await this.getFlags(tenantId)), ...patch };
    this.s.flags.set(tenantId, next);
    return next;
  }
  async appendEvents(events: TelemetryEvent[]) {
    this.s.events.push(...events);
    if (this.s.events.length > 5000) this.s.events.splice(0, this.s.events.length - 5000);
  }
  async listEvents(tenantId: TenantId, limit = 200) {
    return this.s.events.filter((e) => e.tenantId === tenantId).slice(-limit).reverse();
  }
  async addVote(v: ApprovalVote) {
    this.s.votes.push(v);
  }
  async listVotes(tenantId: TenantId, requisitionId: string) {
    return this.s.votes.filter((v) => v.tenantId === tenantId && v.requisitionId === requisitionId);
  }
  async addHandoff(h: HandoffRecord) {
    this.s.handoffs.push(h);
  }
  async listHandoffs(tenantId: TenantId) {
    return this.s.handoffs.filter((h) => h.tenantId === tenantId).reverse();
  }
  async audit(e: Omit<AuditEntry, "auditId" | "hash" | "at">) {
    const prev = [...this.s.audit].reverse().find((a) => a.tenantId === e.tenantId);
    const at = new Date().toISOString();
    const entry: AuditEntry = { ...e, at, auditId: uid("aud"), hash: sha256(`${prev?.hash ?? "genesis"}|${at}|${e.actorId}|${e.action}|${e.target}|${e.detail}`) };
    this.s.audit.push(entry);
    return entry;
  }
  async listAudit(tenantId: TenantId, limit = 100) {
    return this.s.audit.filter((a) => a.tenantId === tenantId).slice(-limit).reverse();
  }
}
