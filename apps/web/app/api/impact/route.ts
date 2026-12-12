import { NextResponse } from "next/server";
import { TENANTS } from "@pragmati/tenants";
import { handle, store } from "@/lib/server";
import { computeImpact } from "@/lib/impact";

export const dynamic = "force-dynamic";

/** GET /api/impact — live leading-metric readout for both tenants. */
export const GET = handle(async () => {
  const s = await store();
  const out = await Promise.all(Object.values(TENANTS).map((cfg) => computeImpact(s, cfg)));
  return NextResponse.json({ tenants: out });
});
