/**
 * Minimal document-database port. Two implementations with identical semantics:
 *  - MongoDb  (MONGODB_URI)  — production (Vercel + MongoDB Atlas)
 *  - MemoryDb (no URI)       — local dev & tests; filters use MongoDB query language via `mingo`
 * Repositories (repo.ts) are written once against this interface.
 */
import { MongoClient, type Db as MongoNativeDb } from "mongodb";
import { Query } from "mingo";

export type Filter = Record<string, unknown>;
export type Sort = Record<string, 1 | -1>;
export interface Update {
  $set?: Record<string, unknown>;
  $unset?: Record<string, "" | 1 | true>;
  $push?: Record<string, unknown>;
  $inc?: Record<string, number>;
}

export interface Collection<T> {
  find(filter?: Filter, opts?: { sort?: Sort; limit?: number }): Promise<T[]>;
  findOne(filter: Filter): Promise<T | null>;
  insertOne(doc: T): Promise<void>;
  insertMany(docs: T[]): Promise<void>;
  updateOne(filter: Filter, update: Update, opts?: { upsert?: boolean }): Promise<number>;
  updateMany(filter: Filter, update: Update): Promise<number>;
  deleteMany(filter: Filter): Promise<number>;
  count(filter?: Filter): Promise<number>;
}

export interface Db {
  readonly kind: "mongodb" | "memory";
  collection<T>(name: string): Collection<T>;
  init(): Promise<void>;
  drop(names: string[]): Promise<void>;
}

// ------------------------------------------------------------------ memory
function applyUpdate(doc: Record<string, unknown>, u: Update) {
  for (const [k, v] of Object.entries(u.$set ?? {})) doc[k] = structuredClone(v);
  for (const k of Object.keys(u.$unset ?? {})) delete doc[k];
  for (const [k, v] of Object.entries(u.$push ?? {})) {
    const arr = Array.isArray(doc[k]) ? (doc[k] as unknown[]) : [];
    arr.push(structuredClone(v));
    doc[k] = arr;
  }
  for (const [k, v] of Object.entries(u.$inc ?? {})) doc[k] = ((doc[k] as number) ?? 0) + v;
}

function sortDocs<T>(docs: T[], sort?: Sort): T[] {
  if (!sort) return docs;
  const keys = Object.entries(sort);
  return [...docs].sort((a, b) => {
    for (const [k, dir] of keys) {
      const av = (a as Record<string, unknown>)[k] as string | number;
      const bv = (b as Record<string, unknown>)[k] as string | number;
      if (av === bv) continue;
      if (av === undefined) return 1;
      if (bv === undefined) return -1;
      return (av < bv ? -1 : 1) * dir;
    }
    return 0;
  });
}

class MemoryCollection<T> implements Collection<T> {
  constructor(private rows: T[]) {}
  private match(filter: Filter = {}) {
    const q = new Query(filter);
    return this.rows.filter((r) => q.test(r as Record<string, unknown>));
  }
  async find(filter?: Filter, opts: { sort?: Sort; limit?: number } = {}) {
    const out = sortDocs(this.match(filter), opts.sort);
    return structuredClone(opts.limit ? out.slice(0, opts.limit) : out);
  }
  async findOne(filter: Filter) {
    const r = this.match(filter)[0];
    return r ? structuredClone(r) : null;
  }
  async insertOne(doc: T) {
    this.rows.push(structuredClone(doc));
  }
  async insertMany(docs: T[]) {
    for (const d of docs) this.rows.push(structuredClone(d));
  }
  async updateOne(filter: Filter, update: Update, opts: { upsert?: boolean } = {}) {
    const r = this.match(filter)[0] as Record<string, unknown> | undefined;
    if (r) {
      applyUpdate(r, update);
      return 1;
    }
    if (opts.upsert) {
      const doc: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(filter)) if (!k.startsWith("$") && (typeof v !== "object" || v === null)) doc[k] = v;
      applyUpdate(doc, update);
      this.rows.push(doc as T);
      return 1;
    }
    return 0;
  }
  async updateMany(filter: Filter, update: Update) {
    const rs = this.match(filter);
    rs.forEach((r) => applyUpdate(r as Record<string, unknown>, update));
    return rs.length;
  }
  async deleteMany(filter: Filter) {
    const rs = new Set(this.match(filter));
    const before = this.rows.length;
    const keep = this.rows.filter((r) => !rs.has(r));
    this.rows.splice(0, this.rows.length, ...keep);
    return before - keep.length;
  }
  async count(filter?: Filter) {
    return this.match(filter).length;
  }
}

const gm = globalThis as unknown as { __pragmatiMemDb?: Map<string, unknown[]> };

export class MemoryDb implements Db {
  readonly kind = "memory" as const;
  private get store() {
    return (gm.__pragmatiMemDb ??= new Map());
  }
  collection<T>(name: string): Collection<T> {
    if (!this.store.has(name)) this.store.set(name, []);
    return new MemoryCollection<T>(this.store.get(name) as T[]);
  }
  async init() {}
  async drop(names: string[]) {
    for (const n of names) this.store.set(n, []);
  }
}

// ------------------------------------------------------------------ mongo
const g = globalThis as unknown as { __pragmatiMongoClient?: Promise<MongoClient>; __pragmatiMongoIdx?: Promise<void> };
const NO_ID = { _id: 0 } as const;

class MongoCollection<T> implements Collection<T> {
  constructor(private db: () => Promise<MongoNativeDb>, private name: string) {}
  private async c() {
    return (await this.db()).collection(this.name);
  }
  async find(filter: Filter = {}, opts: { sort?: Sort; limit?: number } = {}) {
    let cur = (await this.c()).find(filter, { projection: NO_ID });
    if (opts.sort) cur = cur.sort(opts.sort);
    if (opts.limit) cur = cur.limit(opts.limit);
    return (await cur.toArray()) as unknown as T[];
  }
  async findOne(filter: Filter) {
    return ((await (await this.c()).findOne(filter, { projection: NO_ID })) as unknown as T) ?? null;
  }
  async insertOne(doc: T) {
    await (await this.c()).insertOne({ ...(doc as object) });
  }
  async insertMany(docs: T[]) {
    if (docs.length) await (await this.c()).insertMany(docs.map((d) => ({ ...(d as object) })), { ordered: false });
  }
  async updateOne(filter: Filter, update: Update, opts: { upsert?: boolean } = {}) {
    const r = await (await this.c()).updateOne(filter, update as never, { upsert: opts.upsert });
    return r.matchedCount + (r.upsertedCount ?? 0);
  }
  async updateMany(filter: Filter, update: Update) {
    return (await (await this.c()).updateMany(filter, update as never)).matchedCount;
  }
  async deleteMany(filter: Filter) {
    return (await (await this.c()).deleteMany(filter)).deletedCount;
  }
  async count(filter: Filter = {}) {
    return (await this.c()).countDocuments(filter);
  }
}

export class MongoDb implements Db {
  readonly kind = "mongodb" as const;
  constructor(private uri: string, private dbName: string) {}
  private native = async () => {
    g.__pragmatiMongoClient ??= new MongoClient(this.uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 5000, appName: "pragmati-ai-ats" }).connect();
    return (await g.__pragmatiMongoClient).db(this.dbName);
  };
  collection<T>(name: string): Collection<T> {
    return new MongoCollection<T>(this.native, name);
  }
  async init() {
    g.__pragmatiMongoIdx ??= (async () => {
      const db = await this.native();
      const ix = (c: string, spec: Record<string, 1 | -1>, o: Record<string, unknown> = {}) => db.collection(c).createIndex(spec, o).catch(() => undefined);
      await Promise.all([
        ix("users", { email: 1 }, { unique: true }),
        ix("users", { userId: 1 }, { unique: true }),
        ix("requisitions", { tenantId: 1, requisitionId: 1 }, { unique: true }),
        ix("candidates", { tenantId: 1, candidateId: 1 }, { unique: true }),
        ix("candidates", { tenantId: 1, emailNorm: 1 }),
        ix("candidates", { tenantId: 1, phoneNorm: 1 }),
        ix("candidates", { tenantId: 1, confidentialityTier: 1, podId: 1 }),
        ix("applications", { tenantId: 1, requisitionId: 1 }),
        ix("applications", { tenantId: 1, candidateId: 1 }),
        ix("evaluations", { tenantId: 1, requisitionId: 1, createdAt: -1 }),
        ix("notes", { tenantId: 1, candidateId: 1 }),
        ix("approvals", { tenantId: 1, applicationId: 1 }),
        ix("offers", { tenantId: 1, status: 1 }),
        ix("imports", { tenantId: 1, idempotencyKey: 1 }),
        ix("score_cache", { createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 }),
        ix("events", { tenantId: 1, at: -1 }),
        ix("audit_log", { tenantId: 1, at: -1 }),
        ix("meta", { key: 1 }, { unique: true }),
      ]);
    })();
    await g.__pragmatiMongoIdx;
  }
  async drop(names: string[]) {
    const db = await this.native();
    await Promise.all(names.map((n) => db.collection(n).deleteMany({})));
  }
}
