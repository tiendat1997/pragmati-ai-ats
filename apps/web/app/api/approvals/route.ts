import { NextResponse } from "next/server";
import { sha256 } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { z } from "zod";
import { HttpError, adaptersFor, emit, handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

const Body = z.object({
  requisitionId: z.string(),
  candidateId: z.string(),
  node: z.string(),
  decision: z.enum(["approved", "rejected"]),
  justification: z.string().max(500).optional(),
  asPersona: z.string().optional(),
});

/**
 * POST /api/approvals — cast a vote on a parallel approval node (Carbon Bank matrix quorum).
 * The vote is bound to the approver persona's role; each vote gets an immutable decision hash.
 * During a VN-PaySync payroll lock, approving requires a ≥20-char justification (no silent bypass).
 */
export const POST = handle(async (req: Request) => {
  const { cfg, actor: caller } = resolveActor(req);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Invalid body");
  // Demo convenience: the recruiter can "act as" an approver persona of the SAME tenant to walk the flow.
  const persona = b.data.asPersona ? TENANTS[cfg.tenantId].personas.find((p) => p.actorId === b.data.asPersona) : null;
  const actor = persona ? { ...caller, actorId: persona.actorId, role: persona.role, displayName: persona.displayName } : caller;
  const s = await store();
  const r = await s.getRequisition(cfg.tenantId, b.data.requisitionId);
  if (!r) throw new HttpError(404, "Requisition not found");
  const node = adaptersFor(cfg).approval.nodes(r).find((n) => n.node === b.data.node);
  if (!node) throw new HttpError(400, `Unknown approval node ${b.data.node}`);
  if (node.approverRole !== actor.role) throw new HttpError(403, `Node ${node.label} requires role ${node.approverRole}`);
  const flags = await s.getFlags(cfg.tenantId);
  if (flags.simulate_payroll_lock && b.data.decision === "approved" && (b.data.justification ?? "").trim().length < 20) {
    throw new HttpError(422, "VN-PaySync 48h lock active: approving now requires a justification of at least 20 characters (start date will defer to next cycle).");
  }
  const at = new Date().toISOString();
  const vote = {
    tenantId: cfg.tenantId,
    requisitionId: r.requisitionId,
    candidateId: b.data.candidateId,
    node: node.node,
    decision: b.data.decision,
    actor: actor.actorId,
    justification: b.data.justification,
    decisionHash: sha256(`${actor.actorId}|${node.node}|${b.data.candidateId}|${b.data.decision}|${at}`),
    at,
  };
  await s.addVote(vote);
  const votes = (await s.listVotes(cfg.tenantId, r.requisitionId)).filter((v) => v.candidateId === b.data.candidateId);
  const status = adaptersFor(cfg).approval.isAuthorized(votes, r);
  const event = await emit(s, cfg.tenantId, "approval_vote", { requisition_id: r.requisitionId, candidate_id: b.data.candidateId, node: node.node, decision: b.data.decision, authorized: status.authorized, pending: status.pending.length }, { actorRole: actor.role, surface: "workbench", metric: "approval_cycle" });
  await s.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: `APPROVAL_${b.data.decision.toUpperCase()}`, target: b.data.candidateId, detail: `node=${node.node} hash=${vote.decisionHash.slice(0, 12)}` });
  return NextResponse.json({ vote, status, event });
});
