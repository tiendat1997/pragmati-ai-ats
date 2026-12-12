import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth";
import { handle, repo } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/audit — hash-chained audit log for the caller's organisation (or platform). */
export const GET = handle(async (req: Request) => {
  const u = await apiUser(req, "audit.view");
  const r = await repo();
  return NextResponse.json({ entries: await r.listAudit(u.tenantId ?? "platform", 200) });
});
