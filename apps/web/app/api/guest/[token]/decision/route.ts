import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, handle, repo } from "@/lib/server";
import { loadGuestShortlist } from "@/lib/guest";
import { castVote } from "@/lib/workflow";

export const dynamic = "force-dynamic";

const Body = z.object({ applicationId: z.string(), decision: z.enum(["approved", "rejected"]), comment: z.string().max(500).optional() });

/** POST /api/guest/:token/decision — external sign-off, bound to the share token (audited). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const data = await loadGuestShortlist(token);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success || !data.candidates.some((c) => c.applicationId === b.data.applicationId)) throw new HttpError(400, "Candidate is not on this shortlist");
  const voterRole = data.node === "client_hiring_manager" ? "external_guest" : "risk_committee";
  const state = await castVote(await repo(), data.cfg, { actorId: `guest:${data.payload.jti}`, role: voterRole }, b.data.applicationId, data.node, b.data.decision, b.data.comment);
  return NextResponse.json({ ok: true, authorized: state.authorized });
});
