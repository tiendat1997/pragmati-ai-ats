import type { HandoffContext, HandoffPort, HandoffRecord } from "@pragmati/core";
import { hmac, uid } from "@pragmati/core";

/**
 * Carbon Bank: VN-PaySync onboarding hand-off. Respects the 48h payroll lock before
 * statutory disbursement — during the lock the hand-off is DEFERRED (HTTP 423 semantics),
 * logged, and auto-released to the next cycle instead of failing or being force-pushed.
 */
export class VnPaySyncHandoff implements HandoffPort {
  readonly name = "vn_paysync";
  readonly target = "vn_paysync" as const;
  async handoff(args: Parameters<HandoffPort["handoff"]>[0], ctx: HandoffContext): Promise<HandoffRecord> {
    const t0 = Date.now();
    const base = { handoffId: uid("ho"), tenantId: args.tenantId, requisitionId: args.req.requisitionId, candidateId: args.candidate.candidateId, target: this.target, at: ctx.now.toISOString() };
    if (ctx.payrollLockActive) {
      const next = new Date(ctx.now.getTime() + 48 * 3600 * 1000);
      return { ...base, status: "deferred_payroll_lock", latencyMs: Date.now() - t0, detail: `VN-PaySync 48h lock active — onboarding record held, auto-release after ${next.toISOString().slice(0, 16)}Z. Actor ${args.actor.actorId} logged.` };
    }
    await new Promise((r) => setTimeout(r, 40));
    return { ...base, status: "delivered", latencyMs: Date.now() - t0, detail: `Pre-hire record bound to PeopleCore position ${args.req.hcmPositionId ?? "n/a"} at ${args.branchCode ?? "n/a"}, start ${args.startDate ?? "TBD"}; queued for next SFTP batch.` };
  }
}

/**
 * Silico: Bench-Allocation ERP placement webhook. HMAC-SHA256 signed, idempotency key,
 * <500ms SLA. Nightly maintenance lock → queued (deferred_maintenance); HTTP 409 → idempotent
 * reconcile; any other failure is kept for outbox retry — never lost, never blocking.
 */
export class BenchErpWebhookHandoff implements HandoffPort {
  readonly name = "bench_erp_webhook";
  readonly target = "bench_erp" as const;
  async handoff(args: Parameters<HandoffPort["handoff"]>[0], ctx: HandoffContext): Promise<HandoffRecord> {
    const t0 = Date.now();
    const handoffId = uid("ho");
    const payload = JSON.stringify({
      event: "candidate.placed",
      idempotency_key: handoffId,
      requisition_id: args.req.requisitionId,
      client_pod_id: args.req.podId ?? null,
      candidate_ref: args.candidate.candidateId, // pseudonymous — no PII crosses the boundary
      start_date: args.startDate ?? null,
      placed_at: ctx.now.toISOString(),
    });
    const signature = `sha256=${hmac(ctx.signingSecret, payload)}`;
    const base = { handoffId, tenantId: args.tenantId, requisitionId: args.req.requisitionId, candidateId: args.candidate.candidateId, target: this.target, at: ctx.now.toISOString(), signature };
    if (ctx.maintenanceActive) {
      return { ...base, status: "deferred_maintenance", latencyMs: Date.now() - t0, detail: "ERP nightly maintenance lock (01:00–01:30 ICT): placement sync queued in the outbox, retried automatically after the window." };
    }
    if (!ctx.webhookUrl) {
      return { ...base, status: "delivered", latencyMs: Date.now() - t0, detail: "Webhook signed (no endpoint configured — dry run)." };
    }
    try {
      const res = await fetch(ctx.webhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-pragmati-signature": signature }, body: payload, signal: AbortSignal.timeout(2000) });
      const latencyMs = Date.now() - t0;
      if (res.status === 409) {
        // Already allocated with this idempotency key / placement — the ERP is the source of truth: reconcile, don't fail.
        return { ...base, status: "delivered", latencyMs, detail: `ERP HTTP 409 (already allocated) handled idempotently in ${latencyMs}ms — records reconciled, no duplicate placement.` };
      }
      if (!res.ok) return { ...base, status: "failed", latencyMs, detail: `ERP returned HTTP ${res.status} — kept in outbox for retry` };
      return { ...base, status: "delivered", latencyMs, detail: `ERP acknowledged (HTTP ${res.status}) in ${latencyMs}ms — SLA ${latencyMs < 500 ? "met" : "MISSED"}` };
    } catch (e) {
      return { ...base, status: "failed", latencyMs: Date.now() - t0, detail: `ERP unreachable (${(e as Error).message}) — kept in outbox for retry` };
    }
  }
}
