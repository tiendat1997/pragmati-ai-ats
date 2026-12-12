import { NextResponse } from "next/server";
import { z } from "zod";
import { runHandoff } from "@/lib/handoff";
import { HttpError, handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

const Body = z.object({ requisitionId: z.string(), candidateId: z.string() });

/** POST /api/handoff — post-offer hand-off through the tenant's adapter (VN-PaySync or Bench ERP). */
export const POST = handle(async (req: Request) => {
  const { cfg, actor } = resolveActor(req);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Body must be { requisitionId, candidateId }");
  const s = await store();
  const out = await runHandoff(s, cfg, actor, b.data.requisitionId, b.data.candidateId, new URL(req.url).origin);
  return NextResponse.json(out, { status: out.handoff.status === "deferred_payroll_lock" ? 202 : 200 });
});
