import { NextResponse } from "next/server";
import { canSeeCandidate, canSeeRequisition } from "@pragmati/core";
import { adaptersFor, handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/requisitions — requisitions visible to the caller (tenant + tier + pod scoped). */
export const GET = handle(async (req: Request) => {
  const { cfg, actor } = resolveActor(req);
  const s = await store();
  const hcm = adaptersFor(cfg).hcm;
  const reqs = (await s.listRequisitions(cfg.tenantId)).filter((r) => canSeeRequisition(actor, r));
  const out = await Promise.all(
    reqs.map(async (r) => {
      const cands = (await s.listCandidatesForRequisition(cfg.tenantId, r.requisitionId)).filter((c) => canSeeCandidate(actor, c));
      const evals = await s.listEvaluations(cfg.tenantId, r.requisitionId);
      return {
        ...r,
        candidateCount: cands.length,
        screened: evals.length,
        shortlisted: evals.filter((e) => e.decision?.status === "shortlisted").length,
        hcmPosition: hcm.describePosition(r),
      };
    }),
  );
  return NextResponse.json({ requisitions: out });
});
