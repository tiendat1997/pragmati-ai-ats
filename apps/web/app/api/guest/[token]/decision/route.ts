import { NextResponse } from "next/server";
import { sha256, type Actor } from "@pragmati/core";
import { z } from "zod";
import { runHandoff } from "@/lib/handoff";
import { HttpError, emit, handle, store } from "@/lib/server";
import { loadGuestShortlist } from "@/lib/guest";

export const dynamic = "force-dynamic";

const Body = z.object({ candidateId: z.string(), decision: z.enum(["approved", "rejected"]), comment: z.string().max(500).optional() });

/**
 * POST /api/guest/:token/decision — external sign-off. For a guest_client approval policy
 * (Silico) an approval immediately fires the Bench ERP placement webhook.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const data = await loadGuestShortlist(token);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success || !data.payload.c.includes(b.data.candidateId)) throw new HttpError(400, "Candidate is not on this shortlist");
  const s = await store();
  const cfg = data.cfg;
  const at = new Date().toISOString();
  const node = cfg.adapters.approval === "guest_client" ? "client_hiring_manager" : "risk_committee";
  await s.addVote({
    tenantId: cfg.tenantId,
    requisitionId: data.requisition.requisitionId,
    candidateId: b.data.candidateId,
    node,
    decision: b.data.decision,
    actor: `guest:${data.payload.jti}`,
    justification: b.data.comment,
    decisionHash: sha256(`${data.payload.jti}|${b.data.candidateId}|${b.data.decision}|${at}`),
    at,
  });
  const event = await emit(s, cfg.tenantId, "approval_vote", { requisition_id: data.requisition.requisitionId, candidate_id: b.data.candidateId, node, decision: b.data.decision, via: "guest_link" }, { actorRole: "external_guest", surface: "guest_portal", metric: "approval_cycle" });
  await s.audit({ tenantId: cfg.tenantId, actorId: `guest:${data.payload.jti}`, role: "external_guest", action: `GUEST_${b.data.decision.toUpperCase()}`, target: b.data.candidateId, detail: `node=${node}` });

  let handoff = null;
  if (b.data.decision === "approved" && cfg.adapters.approval === "guest_client") {
    const guest: Actor = { actorId: `guest:${data.payload.jti}`, displayName: "Client hiring manager", tenantId: cfg.tenantId, role: "external_guest", podId: data.payload.pod, claims: [] };
    handoff = (await runHandoff(s, cfg, guest, data.requisition.requisitionId, b.data.candidateId, new URL(req.url).origin)).handoff;
  }
  return NextResponse.json({ ok: true, event, handoff });
});
