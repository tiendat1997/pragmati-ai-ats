import { canSeeRequisition, makeEvent, screenCandidates, uid } from "@pragmati/core";
import { z } from "zod";
import { HttpError, adaptersFor, handle, resolveActor, store } from "@/lib/server";
import { candidateView } from "@/lib/views";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ requisitionId: z.string().min(1), candidateIds: z.array(z.string()).max(250).optional() });

/**
 * POST /api/screenings — the "Aha!" endpoint.
 * Returns an NDJSON stream: an immediate `ack` (HTTP 202 semantics, < 250ms), then one
 * `evaluation` line per candidate as it is scored, then `summary`. The browser never blocks
 * on a synchronous LLM call (fixes the 6,840ms P99 / HTTP 504 failure mode).
 */
export const POST = handle(async (req: Request) => {
  const t0 = Date.now();
  const { cfg, actor } = resolveActor(req);
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) throw new HttpError(400, "Body must be { requisitionId, candidateIds? (≤250) }");
  const runId = uid("run");
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      // ACK FIRST: nothing (not even a DB round-trip) sits between the request and the 202 ack.
      const ackMs = Date.now() - t0;
      send({ type: "ack", runId, status: 202, ackMs });
      try {
        const s = await store();
        const requisition = await s.getRequisition(cfg.tenantId, body.data.requisitionId);
        if (!requisition || !canSeeRequisition(actor, requisition)) {
          send({ type: "error", status: 404, message: "Requisition not found" });
          return;
        }
        let candidates = await s.listCandidatesForRequisition(cfg.tenantId, requisition.requisitionId);
        if (body.data.candidateIds?.length) candidates = candidates.filter((c) => body.data.candidateIds!.includes(c.candidateId));
        const byId = new Map(candidates.map((c) => [c.candidateId, c]));
        const [flags, spent] = await Promise.all([s.getFlags(cfg.tenantId), s.spentTodayUsd(cfg.tenantId)]);
        const queued = makeEvent("screening_batch_queued", cfg.tenantId, { run_id: runId, requisition_id: requisition.requisitionId, cv_count: candidates.length, ack_ms: ackMs }, { actorRole: actor.role, surface: "api", metric: "time_to_shortlist" });
        send({ type: "queued", queued: candidates.length, event: queued });
        const result = await screenCandidates(
          { runId, requisition, candidates, actor },
          {
            config: cfg,
            flags,
            adapters: adaptersFor(cfg),
            spentTodayUsd: spent,
            cache: { get: (k) => s.cacheGet(k), set: (k, v) => s.cacheSet(k, v) },
            onPrepared: (info) => send({ type: "prepared", ...info }),
            onEvaluation: (e, progress) => send({ type: "evaluation", progress, evaluation: { ...e, candidate: candidateView(byId.get(e.candidateId)!, actor) } }),
          },
        );
        await s.saveEvaluations(result.evaluations);
        await s.appendEvents([queued, ...result.events]);
        await s.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: "AI_SCREENING_RUN", target: requisition.requisitionId, detail: `run=${runId} evaluated=${result.summary.evaluated} llm=${result.summary.llmCalls} cache=${result.summary.cacheHits} fallback=${result.summary.fallbacks} cost=$${result.summary.costUsd}` });
        send({ type: "summary", summary: result.summary, events: [queued, ...result.events].slice(-60) });
      } catch (e) {
        send({ type: "error", message: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { status: 202, headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-run-id": runId } });
});
