import { NextResponse } from "next/server";
import { TENANTS } from "@pragmati/tenants";
import { apiUser } from "@/lib/auth";
import { handle, repo } from "@/lib/server";
import { computeImpact } from "@/lib/impact";

export const dynamic = "force-dynamic";

/** GET /api/impact — leading metrics from telemetry. Tenant users see their own; platform staff see all. */
export const GET = handle(async (req: Request) => {
  const u = await apiUser(req, "insights.view");
  const r = await repo();
  const cfgs = u.cfg ? [u.cfg] : Object.values(TENANTS);
  return NextResponse.json({ tenants: await Promise.all(cfgs.map((c) => computeImpact(r, c))) });
});
