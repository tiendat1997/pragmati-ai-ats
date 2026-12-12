import { NextResponse } from "next/server";
import { breakerFor } from "@pragmati/core";
import { seedDatabase } from "@pragmati/db";
import { HttpError, handle, repo } from "@/lib/server";

export const dynamic = "force-dynamic";

/** POST /api/admin/reset — re-seed all data. Requires the ADMIN_TOKEN header (CI / ops only). */
export const POST = handle(async (req: Request) => {
  const required = process.env.ADMIN_TOKEN;
  if (!required || req.headers.get("x-admin-token") !== required) throw new HttpError(401, "x-admin-token required");
  const r = await repo();
  const res = await seedDatabase(r);
  breakerFor("carbon_bank").reset();
  breakerFor("silico").reset();
  await r.audit({ tenantId: "platform", actorId: "ops-token", role: "platform_admin", action: "DEMO_RESET", target: "all", detail: JSON.stringify(res) });
  return NextResponse.json({ ok: true, ...res });
});
