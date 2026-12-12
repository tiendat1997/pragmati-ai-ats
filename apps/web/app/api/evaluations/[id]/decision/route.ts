import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, emit, handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

const Body = z.object({ status: z.enum(["shortlisted", "hold", "rejected"]), reason: z.string().max(500).optional(), band: z.enum(["A", "B", "C", "D"]) });

/**
 * POST /api/evaluations/:id/decision — Human-in-the-loop gate.
 * - Rejection always requires a reason code (≥ 20 chars): AI never rejects autonomously.
 * - Shortlisting a Band C/D candidate is an override and requires a justification (≥ 20 chars).
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { cfg, actor } = resolveActor(req);
  if (!["recruiter", "hr_exec"].includes(actor.role)) throw new HttpError(403, "Only recruiters can disposition candidates");
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Invalid body");
  const needsReason = b.data.status === "rejected" || (b.data.status === "shortlisted" && (b.data.band === "C" || b.data.band === "D"));
  if (needsReason && (b.data.reason ?? "").trim().length < 20) {
    throw new HttpError(422, b.data.status === "rejected" ? "Rejection requires a reason of at least 20 characters (no silent rejection)." : "Overriding a Band C/D score requires a justification of at least 20 characters.");
  }
  const s = await store();
  const updated = await s.setDecision(cfg.tenantId, id, { status: b.data.status, by: actor.actorId, reason: b.data.reason, at: new Date().toISOString() });
  if (!updated) throw new HttpError(404, "Evaluation not found");
  const event = await emit(s, cfg.tenantId, "shortlist_decision", { evaluation_id: id, candidate_id: updated.candidateId, decision: b.data.status, band: b.data.band, override: needsReason && b.data.status === "shortlisted" }, { actorRole: actor.role, surface: "workbench", metric: "trust" });
  await s.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: `HITL_${b.data.status.toUpperCase()}`, target: updated.candidateId, detail: `band=${b.data.band} score=${updated.score}${b.data.reason ? " reason_len=" + b.data.reason.length : ""}` });
  return NextResponse.json({ evaluation: updated, event });
});
