import { MemoryDb, MongoDb, type Db } from "./db.ts";
import { Repo } from "./repo.ts";

const g = globalThis as unknown as { __pragmatiRepo?: Repo };

/** MongoDB when MONGODB_URI is configured, otherwise the in-memory database (dev/tests). */
export function getRepo(): Repo {
  if (!g.__pragmatiRepo) {
    const uri = process.env.MONGODB_URI;
    const db: Db = uri ? new MongoDb(uri, process.env.MONGODB_DB || "pragmati_ats") : new MemoryDb();
    g.__pragmatiRepo = new Repo(db);
  }
  return g.__pragmatiRepo;
}

export { MemoryDb, MongoDb, Repo };
export type { Db } from "./db.ts";
export type { AuditEntry } from "./repo.ts";
export { COLLECTIONS } from "./repo.ts";
export { ensureSeeded, seedDatabase, SEED_VERSION } from "./seed-run.ts";
export { REQUISITIONS, SHOWCASE, SEED_USERS, DEFAULT_SEED_PASSWORD, buildCandidates, buildApplications } from "./seed.ts";
