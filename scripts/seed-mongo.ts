// Wipes and re-seeds MongoDB with the deterministic demo data (npm run seed). Requires MONGODB_URI.
import { MongoStore } from "../packages/db/src/mongo.ts";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set");
  process.exit(1);
}
const store = new MongoStore(uri, process.env.MONGODB_DB || "pragmati_ats");
await store.reset();
console.log("Seeded:", (await store.listRequisitions("carbon_bank")).length, "Carbon Bank +", (await store.listRequisitions("silico")).length, "Silico requisitions");
process.exit(0);
