import { MemoryStore } from "./memory.ts";
import { MongoStore } from "./mongo.ts";
import type { Store } from "./store.ts";

const g = globalThis as unknown as { __pragmatiStore?: Store };

/** MongoDB when MONGODB_URI is configured, otherwise the seeded in-memory store. */
export function getStore(): Store {
  if (!g.__pragmatiStore) {
    const uri = process.env.MONGODB_URI;
    g.__pragmatiStore = uri ? new MongoStore(uri, process.env.MONGODB_DB || "pragmati_ats") : new MemoryStore();
  }
  return g.__pragmatiStore;
}

export { MemoryStore, MongoStore };
export type { AuditEntry, Store } from "./store.ts";
export { REQUISITIONS, SHOWCASE, buildCandidates } from "./seed.ts";
