import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, handle } from "@/lib/server";
import { guestDecide } from "@/lib/guest";

export const dynamic = "force-dynamic";

const Body = z.object({ applicationId: z.string(), decision: z.enum(["approved", "rejected", "hold"]), comment: z.string().max(500).optional() });

/** POST /api/guest/:token/decision — Request interview / Hold / Pass (or Approve / Decline), bound to the token (audited). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Invalid decision");
  const res = await guestDecide(token, b.data);
  return NextResponse.json({ ok: true, ...res });
});
