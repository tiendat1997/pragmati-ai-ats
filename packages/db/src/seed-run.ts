import { hashPassword, type User } from "@pragmati/core";
import { REQUISITIONS, SEED_USERS, DEFAULT_SEED_PASSWORD, buildApplications, buildCandidates, buildVotes } from "./seed.ts";
import { COLLECTIONS, type Repo } from "./repo.ts";

/** Bump when the seed's shape changes: a database seeded with an older version is re-seeded. */
export const SEED_VERSION = 4;

export async function seedDatabase(repo: Repo, password = process.env.SEED_PASSWORD || DEFAULT_SEED_PASSWORD) {
  await repo.db.drop([...COLLECTIONS]);
  const at = new Date().toISOString();
  const hash = hashPassword(password); // one hash for all seed accounts (each user can change theirs)
  const users: User[] = SEED_USERS.map((u) => ({ ...u, passwordHash: hash, sessionVersion: 1, active: true, failedLogins: 0, lockedUntil: null, lastLoginAt: null, createdAt: at, createdBy: "seed" }));
  for (const u of users) await repo.createUser(u);
  for (const r of structuredClone(REQUISITIONS)) await repo.createRequisition({ ...r, ownerId: r.tenantId === "carbon_bank" ? "u_cb_khanh" : r.podId === "pod_us_core" ? "u_si_uscore" : r.podId === "pod_eu_insurtech" ? "u_si_eu" : "u_si_ussaas" });
  const cands = buildCandidates();
  await repo.db.collection("candidates").insertMany(cands);
  await repo.db.collection("applications").insertMany(buildApplications(cands));
  await repo.db.collection("approvals").insertMany(buildVotes());
  await repo.setMeta("seed", { version: SEED_VERSION, at });
  return { users: users.length, requisitions: REQUISITIONS.length, candidates: cands.length };
}

const g = globalThis as unknown as { __pragmatiSeedCheck?: Promise<void> };

/** Seeds an empty (or older-version) database once per process. Concurrent cold starts are tolerated. */
export function ensureSeeded(repo: Repo): Promise<void> {
  g.__pragmatiSeedCheck ??= (async () => {
    await repo.db.init();
    const meta = (await repo.getMeta("seed")) as { version?: number } | null;
    if (meta?.version === SEED_VERSION) return;
    // Lock row so two cold serverless instances don't seed concurrently.
    const lockKey = `seeding:v${SEED_VERSION}`;
    try {
      await repo.db.collection("meta").insertOne({ key: lockKey, value: new Date().toISOString() });
    } catch {
      return; // another instance is seeding
    }
    await seedDatabase(repo);
    await repo.db.collection("meta").insertOne({ key: lockKey, value: "done" }).catch(() => undefined);
  })().catch((e) => {
    g.__pragmatiSeedCheck = undefined;
    throw e;
  });
  return g.__pragmatiSeedCheck;
}
