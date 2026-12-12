import { NextResponse } from "next/server";
import { breakerFor } from "@pragmati/core";
import { HttpError, handle, store } from "@/lib/server";

export const dynamic = "force-dynamic";

/** POST /api/admin/reset — restore the deterministic demo seed (guarded by ADMIN_TOKEN when set). */
export const POST = handle(async (req: Request) => {
  const required = process.env.ADMIN_TOKEN;
  if (required && req.headers.get("x-admin-token") !== required) throw new HttpError(401, "x-admin-token required");
  const s = await store();
  await s.reset();
  breakerFor("carbon_bank").reset();
  breakerFor("silico").reset();
  return NextResponse.json({ ok: true, store: s.kind });
});
