// Wipes and re-seeds MongoDB with the pilot data and staff accounts (npm run seed). Requires MONGODB_URI.
import { MongoDb } from "../packages/db/src/db.ts";
import { Repo } from "../packages/db/src/repo.ts";
import { seedDatabase } from "../packages/db/src/seed-run.ts";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set");
  process.exit(1);
}
const repo = new Repo(new MongoDb(uri, process.env.MONGODB_DB || "pragmati_ats"));
await repo.db.init();
console.log("Seeded:", await seedDatabase(repo));
process.exit(0);
