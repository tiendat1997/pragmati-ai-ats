import { MongoClient, type Db } from "mongodb";
import type { ApprovalVote, CachedScore, Candidate, Evaluation, FeatureFlags, HandoffRecord, Requisition, TelemetryEvent, TenantId } from "@pragmati/core";
import { sha256, uid } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { REQUISITIONS, buildCandidates } from "./seed.ts";
import type { AuditEntry, Store } from "./store.ts";

// Re-use one client across hot reloads and warm serverless invocations.
const g = globalThis as unknown as { __pragmatiMongo?: Promise<MongoClient>; __pragmatiIdx?: Promise<void> };

const NO_ID = { projection: { _id: 0 } } as const;

export class MongoStore implements Store {
  readonly kind = "mongodb" as const;
  constructor(private uri: string, private dbName: string) {}

  private async db(): Promise<Db> {
    g.__pragmatiMongo ??= new MongoClient(this.uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 4000, appName: "pragmati-ai-ats" }).connect();
    const db = (await g.__pragmatiMongo).db(this.dbName);
    g.__pragmatiIdx ??= this.indexes(db);
    await g.__pragmatiIdx;
    return db;
  }

  private async indexes(db: Db) {
    await Promise.all([
      db.collection("requisitions").createIndex({ tenantId: 1, requisitionId: 1 }, { unique: true }),
      // Pre-retrieval security columns are first-class & indexed (CLUE-3 remediation).
      db.collection("candidates").createIndex({ tenantId: 1, requisitionIds: 1, confidentialityTier: 1, podId: 1 }),
      db.collection("candidates").createIndex({ tenantId: 1, candidateId: 1 }, { unique: true }),
      db.collection("evaluations").createIndex({ tenantId: 1, requisitionId: 1, createdAt: -1 }),
      db.collection("score_cache").createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 }),
      db.collection("events").createIndex({ tenantId: 1, at: -1 }),
      db.collection("events").createIndex({ atDate: 1 }, { expireAfterSeconds: 90 * 24 * 3600 }),
      db.collection("approvals").createIndex({ tenantId: 1, requisitionId: 1 }),
      db.collection("handoffs").createIndex({ tenantId: 1, at: -1 }),
      db.collection("audit_log").createIndex({ tenantId: 1, at: -1 }),
    ]);
  }

  async ensureSeed() {
    const db = await this.db();
    if ((await db.collection("requisitions").countDocuments({}, { limit: 1 })) > 0) return;
    // Two cold serverless instances may seed concurrently: unique indexes + unordered inserts
    // make the second one a no-op instead of an error.
    const tolerant = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        const err = e as { code?: number; writeErrors?: { code?: number } | { code?: number }[] };
        const list = Array.isArray(err.writeErrors) ? err.writeErrors : err.writeErrors ? [err.writeErrors] : [];
        const dup = err.code === 11000 || (list.length > 0 && list.every((w) => w.code === 11000));
        if (!dup) throw e;
      }
    };
    await tolerant(db.collection("requisitions").insertMany(structuredClone(REQUISITIONS) as never[], { ordered: false }));
    await tolerant(db.collection("candidates").insertMany(buildCandidates() as never[], { ordered: false }));
  }

  async reset() {
    const db = await this.db();
    await Promise.all(
      ["requisitions", "candidates", "evaluations", "score_cache", "flags", "events", "approvals", "handoffs", "audit_log"].map((c) => db.collection(c).deleteMany({})),
    );
    await this.ensureSeed();
  }

  async listRequisitions(tenantId: TenantId) {
    return (await this.db()).collection<Requisition>("requisitions").find({ tenantId }, NO_ID).toArray();
  }
  async getRequisition(tenantId: TenantId, requisitionId: string) {
    return (await this.db()).collection<Requisition>("requisitions").findOne({ tenantId, requisitionId }, NO_ID);
  }
  async listCandidatesForRequisition(tenantId: TenantId, requisitionId: string) {
    return (await this.db()).collection<Candidate>("candidates").find({ tenantId, requisitionIds: requisitionId }, NO_ID).toArray();
  }
  async getCandidates(tenantId: TenantId, ids: string[]) {
    return (await this.db()).collection<Candidate>("candidates").find({ tenantId, candidateId: { $in: ids } }, NO_ID).toArray();
  }
  async saveEvaluations(evals: Evaluation[]) {
    if (evals.length) await (await this.db()).collection("evaluations").insertMany(structuredClone(evals) as never[]);
  }
  async listEvaluations(tenantId: TenantId, requisitionId: string) {
    const all = await (await this.db()).collection<Evaluation>("evaluations").find({ tenantId, requisitionId }, NO_ID).sort({ createdAt: 1 }).toArray();
    const latest = new Map<string, Evaluation>();
    for (const e of all) latest.set(e.candidateId, e);
    return [...latest.values()];
  }
  async setDecision(tenantId: TenantId, evaluationId: string, decision: NonNullable<Evaluation["decision"]>) {
    const res = await (await this.db())
      .collection<Evaluation>("evaluations")
      .findOneAndUpdate({ tenantId, evaluationId }, { $set: { decision } }, { returnDocument: "after", projection: { _id: 0 } });
    return res ?? null;
  }
  async spentTodayUsd(tenantId: TenantId) {
    const day = new Date().toISOString().slice(0, 10);
    const [r] = await (await this.db())
      .collection("evaluations")
      .aggregate<{ s: number }>([{ $match: { tenantId, createdAt: { $gte: day } } }, { $group: { _id: null, s: { $sum: "$costUsd" } } }])
      .toArray();
    return r?.s ?? 0;
  }
  async cacheGet(key: string) {
    const d = await (await this.db()).collection<CachedScore & { key: string }>("score_cache").findOne({ key }, { projection: { _id: 0, key: 0, createdAt: 0 } });
    return (d as CachedScore | null) ?? null;
  }
  async cacheSet(key: string, v: CachedScore) {
    await (await this.db()).collection("score_cache").updateOne({ key }, { $set: { key, ...v, createdAt: new Date() } }, { upsert: true });
  }
  async cacheClear() {
    await (await this.db()).collection("score_cache").deleteMany({});
  }
  async getFlags(tenantId: TenantId) {
    const d = await (await this.db()).collection<{ tenantId: string; flags: FeatureFlags }>("flags").findOne({ tenantId });
    return { ...TENANTS[tenantId].defaultFlags, ...(d?.flags ?? {}) };
  }
  async setFlags(tenantId: TenantId, patch: Partial<FeatureFlags>) {
    const next = { ...(await this.getFlags(tenantId)), ...patch };
    await (await this.db()).collection("flags").updateOne({ tenantId }, { $set: { tenantId, flags: next } }, { upsert: true });
    return next;
  }
  async appendEvents(events: TelemetryEvent[]) {
    if (events.length) await (await this.db()).collection("events").insertMany(events.map((e) => ({ ...e, atDate: new Date(e.at) })) as never[]);
  }
  async listEvents(tenantId: TenantId, limit = 200) {
    return (await this.db())
      .collection<TelemetryEvent>("events")
      .find({ tenantId }, { projection: { _id: 0, atDate: 0 } })
      .sort({ at: -1 })
      .limit(limit)
      .toArray();
  }
  async addVote(v: ApprovalVote) {
    await (await this.db()).collection("approvals").insertOne({ ...v });
  }
  async listVotes(tenantId: TenantId, requisitionId: string) {
    return (await this.db()).collection<ApprovalVote>("approvals").find({ tenantId, requisitionId }, NO_ID).sort({ at: 1 }).toArray();
  }
  async addHandoff(h: HandoffRecord) {
    await (await this.db()).collection("handoffs").insertOne({ ...h });
  }
  async listHandoffs(tenantId: TenantId) {
    return (await this.db()).collection<HandoffRecord>("handoffs").find({ tenantId }, NO_ID).sort({ at: -1 }).limit(100).toArray();
  }
  async audit(e: Omit<AuditEntry, "auditId" | "hash" | "at">) {
    const col = (await this.db()).collection<AuditEntry>("audit_log");
    const prev = await col.findOne({ tenantId: e.tenantId }, { sort: { at: -1 } });
    const at = new Date().toISOString();
    const entry: AuditEntry = { ...e, at, auditId: uid("aud"), hash: sha256(`${prev?.hash ?? "genesis"}|${at}|${e.actorId}|${e.action}|${e.target}|${e.detail}`) };
    await col.insertOne({ ...entry });
    return entry;
  }
  async listAudit(tenantId: TenantId, limit = 100) {
    return (await this.db()).collection<AuditEntry>("audit_log").find({ tenantId }, NO_ID).sort({ at: -1 }).limit(limit).toArray();
  }
}
