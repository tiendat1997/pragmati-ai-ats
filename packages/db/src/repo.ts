/**
 * Repositories — every read and write is tenant-scoped by an explicit tenantId argument.
 * Pod / confidentiality scoping is applied by callers through @pragmati/core rbac helpers
 * (and the scope filters below), BEFORE data reaches a page, a prompt or a log.
 */
import type {
  Actor,
  Application,
  ApprovalVote,
  CachedScore,
  Candidate,
  Evaluation,
  FeatureFlags,
  HandoffRecord,
  ImportJob,
  Note,
  Offer,
  Requisition,
  TelemetryEvent,
  TenantId,
  User,
} from "@pragmati/core";
import { candidateScopeFilter, requisitionScopeFilter, sha256, uid } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import type { Db, Filter } from "./db.ts";

export interface AuditEntry {
  auditId: string;
  tenantId: TenantId | "platform";
  at: string;
  actorId: string;
  role: string;
  action: string;
  target: string;
  detail: string;
  hash: string;
}

export const COLLECTIONS = [
  "users",
  "requisitions",
  "candidates",
  "applications",
  "evaluations",
  "notes",
  "approvals",
  "offers",
  "imports",
  "score_cache",
  "flags",
  "events",
  "audit_log",
  "handoffs",
  "meta",
] as const;

const now = () => new Date().toISOString();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export class Repo {
  constructor(readonly db: Db) {}
  private c<T>(name: (typeof COLLECTIONS)[number]) {
    return this.db.collection<T>(name);
  }

  // ---------------------------------------------------------------- meta
  async getMeta(key: string) {
    return (await this.c<{ key: string; value: unknown }>("meta").findOne({ key }))?.value ?? null;
  }
  async setMeta(key: string, value: unknown) {
    await this.c("meta").updateOne({ key }, { $set: { key, value } }, { upsert: true });
  }

  // ---------------------------------------------------------------- users
  findUserByEmail(email: string) {
    return this.c<User>("users").findOne({ email: email.trim().toLowerCase() });
  }
  getUser(userId: string) {
    return this.c<User>("users").findOne({ userId });
  }
  listUsers(tenantId: TenantId | null) {
    return this.c<User>("users").find({ tenantId }, { sort: { role: 1, name: 1 } });
  }
  async createUser(u: User) {
    await this.c<User>("users").insertOne({ ...u, email: u.email.trim().toLowerCase() });
  }
  async updateUser(userId: string, set: Partial<User>, inc: Partial<Record<keyof User, number>> = {}) {
    await this.c<User>("users").updateOne({ userId }, { $set: set, ...(Object.keys(inc).length ? { $inc: inc as Record<string, number> } : {}) });
  }

  // ---------------------------------------------------------------- requisitions
  listRequisitions(actor: Actor, extra: Filter = {}) {
    return this.c<Requisition>("requisitions").find({ ...requisitionScopeFilter(actor), ...extra }, { sort: { createdAt: -1 } });
  }
  getRequisition(tenantId: TenantId, requisitionId: string) {
    return this.c<Requisition>("requisitions").findOne({ tenantId, requisitionId });
  }
  findRequisitionByExternalRef(tenantId: TenantId, externalRef: string) {
    return this.c<Requisition>("requisitions").findOne({ tenantId, externalRef });
  }
  async createRequisition(r: Requisition) {
    await this.c<Requisition>("requisitions").insertOne(r);
  }
  async updateRequisition(tenantId: TenantId, requisitionId: string, set: Partial<Requisition>) {
    await this.c("requisitions").updateOne({ tenantId, requisitionId }, { $set: { ...set, updatedAt: now() } });
  }

  // ---------------------------------------------------------------- candidates
  async searchCandidates(actor: Actor, q: { text?: string; skill?: string; availability?: string; supply?: string; limit?: number } = {}) {
    const and: Filter[] = [candidateScopeFilter(actor)];
    if (q.text?.trim()) {
      const re = { $regex: esc(q.text.trim()), $options: "i" };
      and.push({ $or: [{ fullName: re }, { headline: re }, { skills: re }, { location: re }] });
    }
    if (q.skill?.trim()) and.push({ skills: { $regex: `^${esc(q.skill.trim())}$`, $options: "i" } });
    if (q.availability) and.push({ availability: q.availability });
    if (q.supply) and.push({ "supply.type": q.supply });
    return this.c<Candidate>("candidates").find({ $and: and }, { sort: { updatedAt: -1, appliedAt: -1 }, limit: q.limit ?? 200 });
  }
  getCandidate(tenantId: TenantId, candidateId: string) {
    return this.c<Candidate>("candidates").findOne({ tenantId, candidateId });
  }
  getCandidates(tenantId: TenantId, ids: string[]) {
    return this.c<Candidate>("candidates").find({ tenantId, candidateId: { $in: ids } });
  }
  findCandidateByContact(tenantId: TenantId, emailNorm: string | null, phoneNorm: string | null) {
    const or: Filter[] = [];
    if (emailNorm) or.push({ emailNorm });
    if (phoneNorm) or.push({ phoneNorm });
    if (!or.length) return Promise.resolve([] as Candidate[]);
    return this.c<Candidate>("candidates").find({ tenantId, $or: or }, { limit: 3 });
  }
  async createCandidate(c: Candidate) {
    await this.c<Candidate>("candidates").insertOne(c);
  }
  async updateCandidate(tenantId: TenantId, candidateId: string, set: Partial<Candidate>, push?: Record<string, unknown>) {
    await this.c("candidates").updateOne({ tenantId, candidateId }, { $set: { ...set, updatedAt: now() }, ...(push ? { $push: push } : {}) });
  }
  countCandidates(tenantId: TenantId) {
    return this.c("candidates").count({ tenantId });
  }

  // ---------------------------------------------------------------- applications
  listApplicationsByRequisition(tenantId: TenantId, requisitionId: string) {
    return this.c<Application>("applications").find({ tenantId, requisitionId }, { sort: { updatedAt: -1 } });
  }
  listApplicationsByCandidate(tenantId: TenantId, candidateId: string) {
    return this.c<Application>("applications").find({ tenantId, candidateId }, { sort: { updatedAt: -1 } });
  }
  listApplications(tenantId: TenantId, filter: Filter = {}) {
    return this.c<Application>("applications").find({ tenantId, ...filter }, { sort: { updatedAt: -1 } });
  }
  getApplication(tenantId: TenantId, applicationId: string) {
    return this.c<Application>("applications").findOne({ tenantId, applicationId });
  }
  findApplication(tenantId: TenantId, requisitionId: string, candidateId: string) {
    return this.c<Application>("applications").findOne({ tenantId, requisitionId, candidateId });
  }
  async createApplication(a: Application) {
    await this.c<Application>("applications").insertOne(a);
  }
  /** Conditional stage move: only succeeds if the application is still in `from` (no lost updates). */
  async moveApplication(tenantId: TenantId, applicationId: string, from: Application["stage"], to: Application["stage"], by: string, reasonCode?: string | null, note?: string | null, extra: Partial<Application> = {}) {
    const at = now();
    return this.c("applications").updateOne(
      { tenantId, applicationId, stage: from },
      { $set: { ...extra, stage: to, updatedAt: at }, $push: { history: { from, to, by, at, reasonCode: reasonCode ?? null, note: note ?? null } } },
    );
  }
  async updateApplication(tenantId: TenantId, applicationId: string, set: Partial<Application>) {
    await this.c("applications").updateOne({ tenantId, applicationId }, { $set: { ...set, updatedAt: now() } });
  }

  // ---------------------------------------------------------------- evaluations & cache
  async saveEvaluations(evals: Evaluation[]) {
    await this.c<Evaluation>("evaluations").insertMany(evals);
  }
  getEvaluation(tenantId: TenantId, evaluationId: string) {
    return this.c<Evaluation>("evaluations").findOne({ tenantId, evaluationId });
  }
  async latestEvaluations(tenantId: TenantId, requisitionId: string) {
    const all = await this.c<Evaluation>("evaluations").find({ tenantId, requisitionId }, { sort: { createdAt: 1 } });
    const latest = new Map<string, Evaluation>();
    for (const e of all) latest.set(e.candidateId, e);
    return [...latest.values()];
  }
  async spentTodayUsd(tenantId: TenantId) {
    const day = now().slice(0, 10);
    const evals = await this.c<Evaluation>("evaluations").find({ tenantId, createdAt: { $gte: day }, costUsd: { $gt: 0 } });
    return evals.reduce((s, e) => s + e.costUsd, 0);
  }
  async cacheGet(key: string) {
    const d = await this.c<CachedScore & { key: string; createdAt: Date }>("score_cache").findOne({ key });
    if (!d) return null;
    const { key: _k, createdAt: _c, ...rest } = d;
    return rest as CachedScore;
  }
  async cacheSet(key: string, v: CachedScore) {
    await this.c("score_cache").updateOne({ key }, { $set: { key, ...v, createdAt: new Date() } }, { upsert: true });
  }
  async cacheClear() {
    await this.c("score_cache").deleteMany({});
  }

  // ---------------------------------------------------------------- notes (pod-private)
  listNotes(tenantId: TenantId, candidateId: string, podId: string | undefined) {
    return this.c<Note>("notes").find({ tenantId, candidateId, podId: podId ?? null }, { sort: { createdAt: -1 } });
  }
  async addNote(n: Note) {
    await this.c<Note>("notes").insertOne(n);
  }

  // ---------------------------------------------------------------- approvals
  async addVote(v: ApprovalVote) {
    await this.c<ApprovalVote>("approvals").insertOne(v);
  }
  listVotes(tenantId: TenantId, applicationId: string) {
    return this.c<ApprovalVote>("approvals").find({ tenantId, applicationId }, { sort: { at: 1 } });
  }
  listVotesForRequisition(tenantId: TenantId, requisitionId: string) {
    return this.c<ApprovalVote>("approvals").find({ tenantId, requisitionId }, { sort: { at: 1 } });
  }

  // ---------------------------------------------------------------- offers / hand-off
  listOffers(tenantId: TenantId, filter: Filter = {}) {
    return this.c<Offer>("offers").find({ tenantId, ...filter }, { sort: { updatedAt: -1 } });
  }
  getOffer(tenantId: TenantId, offerId: string) {
    return this.c<Offer>("offers").findOne({ tenantId, offerId });
  }
  async inFlightNationalIds(tenantId: TenantId, exceptOfferId?: string) {
    const offers = await this.c<Offer>("offers").find({ tenantId, status: { $in: ["held", "delivered"] } });
    return offers.filter((o) => o.offerId !== exceptOfferId && o.nationalId).map((o) => o.nationalId as string);
  }
  async createOffer(o: Offer) {
    await this.c<Offer>("offers").insertOne(o);
  }
  /** Conditional update — returns 0 if the offer's status moved meanwhile (409 for the caller). */
  updateOffer(tenantId: TenantId, offerId: string, fromStatuses: Offer["status"][], set: Partial<Offer>, inc?: Record<string, number>) {
    return this.c("offers").updateOne({ tenantId, offerId, status: { $in: fromStatuses } }, { $set: { ...set, updatedAt: now() }, ...(inc ? { $inc: inc } : {}) });
  }
  async addHandoff(h: HandoffRecord) {
    await this.c<HandoffRecord>("handoffs").insertOne(h);
  }
  listHandoffs(tenantId: TenantId) {
    return this.c<HandoffRecord>("handoffs").find({ tenantId }, { sort: { at: -1 }, limit: 200 });
  }

  // ---------------------------------------------------------------- imports
  findImportByKey(tenantId: TenantId, idempotencyKey: string) {
    return this.c<ImportJob>("imports").findOne({ tenantId, idempotencyKey });
  }
  getImport(tenantId: TenantId, jobId: string) {
    return this.c<ImportJob>("imports").findOne({ tenantId, jobId });
  }
  listImports(tenantId: TenantId, podId?: string) {
    return this.c<ImportJob>("imports").find({ tenantId, ...(podId ? { podId } : {}) }, { sort: { createdAt: -1 }, limit: 50 });
  }
  async saveImport(j: ImportJob) {
    await this.c<ImportJob>("imports").insertOne(j);
  }

  // ---------------------------------------------------------------- flags
  async getFlags(tenantId: TenantId): Promise<FeatureFlags> {
    const d = await this.c<{ tenantId: string; flags: FeatureFlags }>("flags").findOne({ tenantId });
    return { ...TENANTS[tenantId].defaultFlags, ...(d?.flags ?? {}) };
  }
  async setFlags(tenantId: TenantId, patch: Partial<FeatureFlags>) {
    const next = { ...(await this.getFlags(tenantId)), ...patch };
    await this.c("flags").updateOne({ tenantId }, { $set: { tenantId, flags: next } }, { upsert: true });
    return next;
  }

  // ---------------------------------------------------------------- telemetry & audit
  async appendEvents(events: TelemetryEvent[]) {
    await this.c<TelemetryEvent>("events").insertMany(events.filter(Boolean));
  }
  listEvents(tenantId: TenantId, limit = 200) {
    return this.c<TelemetryEvent>("events").find({ tenantId }, { sort: { at: -1 }, limit });
  }
  async audit(e: Omit<AuditEntry, "auditId" | "hash" | "at">) {
    const col = this.c<AuditEntry>("audit_log");
    const [prev] = await col.find({ tenantId: e.tenantId }, { sort: { at: -1 }, limit: 1 });
    const at = now();
    const entry: AuditEntry = { ...e, at, auditId: uid("aud"), hash: sha256(`${prev?.hash ?? "genesis"}|${at}|${e.actorId}|${e.action}|${e.target}|${e.detail}`) };
    await col.insertOne(entry);
    return entry;
  }
  listAudit(tenantId: TenantId | "platform", limit = 200) {
    return this.c<AuditEntry>("audit_log").find({ tenantId }, { sort: { at: -1 }, limit });
  }
}
