import { NextResponse } from "next/server";
import { handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/audit — append-only, hash-chained decision log (SBV-exportable JSON). */
export const GET = handle(async (req: Request) => {
  const { cfg } = resolveActor(req);
  const s = await store();
  return NextResponse.json({ entries: await s.listAudit(cfg.tenantId, 200) });
});
