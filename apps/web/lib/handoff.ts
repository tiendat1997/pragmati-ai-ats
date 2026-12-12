import "server-only";
import type { Actor, TenantConfig } from "@pragmati/core";
import type { Store } from "@pragmati/db";
import { HttpError, adaptersFor, emit, signingSecret } from "./server";

/** Runs the tenant's hand-off adapter once the tenant's approval policy is satisfied. */
export async function runHandoff(s: Store, cfg: TenantConfig, actor: Actor, requisitionId: string, candidateId: string, origin: string) {
  const req = await s.getRequisition(cfg.tenantId, requisitionId);
  const [cand] = await s.getCandidates(cfg.tenantId, [candidateId]);
  if (!req || !cand) throw new HttpError(404, "Requisition or candidate not found");
  const adapters = adaptersFor(cfg);
  const votes = (await s.listVotes(cfg.tenantId, requisitionId)).filter((v) => v.candidateId === candidateId);
  const status = adapters.approval.isAuthorized(votes, req);
  if (!status.authorized) throw new HttpError(409, `Offer not authorized yet — pending: ${status.pending.join(", ") || "rejected by " + status.rejectedBy}`);
  const flags = await s.getFlags(cfg.tenantId);
  const rec = await adapters.handoff.handoff(
    { tenantId: cfg.tenantId, req, candidate: cand, actor },
    {
      now: new Date(),
      payrollLockActive: flags.simulate_payroll_lock,
      signingSecret: signingSecret(),
      webhookUrl: cfg.integration.webhookPath ? `${origin}${cfg.integration.webhookPath}` : undefined,
    },
  );
  await s.addHandoff(rec);
  const event = await emit(
    s,
    cfg.tenantId,
    "handoff_completed",
    { requisition_id: requisitionId, candidate_id: candidateId, target: rec.target, status: rec.status, latency_ms: rec.latencyMs, sla_ms: cfg.integration.webhookSlaMs ?? null },
    { actorRole: actor.role, surface: "api", metric: "handoff_latency" },
  );
  await s.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: `HANDOFF_${rec.status.toUpperCase()}`, target: candidateId, detail: rec.detail });
  return { handoff: rec, event };
}
