import { NextResponse } from "next/server";
import { canSeeCandidate, canSeeRequisition } from "@pragmati/core";
import { HttpError, adaptersFor, handle, resolveActor, store } from "@/lib/server";
import { candidateView, joinEvals } from "@/lib/views";

export const dynamic = "force-dynamic";

/** GET /api/requisitions/:id — requisition, scoped candidate pool, latest evaluations, approval state. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { cfg, actor } = resolveActor(req);
  const s = await store();
  const r = await s.getRequisition(cfg.tenantId, id);
  if (!r || !canSeeRequisition(actor, r)) throw new HttpError(404, "Requisition not found"); // 404, not 403: don't leak existence
  const all = await s.listCandidatesForRequisition(cfg.tenantId, id);
  const cands = all.filter((c) => canSeeCandidate(actor, c));
  const evals = await s.listEvaluations(cfg.tenantId, id);
  const adapters = adaptersFor(cfg);
  const votes = await s.listVotes(cfg.tenantId, id);
  const handoffs = (await s.listHandoffs(cfg.tenantId)).filter((h) => h.requisitionId === id);
  const shortlisted = evals.filter((e) => e.decision?.status === "shortlisted").map((e) => e.candidateId);
  const approvals = shortlisted.map((cid) => {
    const v = votes.filter((x) => x.candidateId === cid);
    return { candidateId: cid, votes: v, ...adapters.approval.isAuthorized(v, r) };
  });
  return NextResponse.json({
    requisition: { ...r, hcmPosition: adapters.hcm.describePosition(r) },
    candidates: cands.map((c) => candidateView(c, actor)),
    hiddenByPolicy: all.length - cands.length,
    evaluations: joinEvals(evals, cands, actor),
    approvalNodes: adapters.approval.nodes(r),
    approvals,
    handoffs,
  });
});
