import { NextResponse } from "next/server";
import { ACTIVE_STAGES, canSeeCandidate, makeEvent, screenCandidates, uid, type Candidate, type Evaluation, type Stage } from "@pragmati/core";
import { z } from "zod";
import { apiTenantUser } from "@/lib/auth";
import { HttpError, adaptersFor, handle, repo } from "@/lib/server";
import { visibleRequisition } from "@/lib/workflow";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const view = (c: Candidate) => ({
  candidateId: c.candidateId,
  displayName: c.fullName,
  masked: false,
  headline: c.headline,
  yearsExperience: c.yearsExperience,
  location: c.location,
  source: c.source,
  podId: c.podId,
  pages: c.pages.length,
  chars: c.pages.reduce((s, p) => s + p.text.length, 0),
});

/** GET /api/screenings?requisitionId= — latest evaluation per visible candidate. */
export const GET = handle(async (req: Request) => {
  const u = await apiTenantUser(req, "requisition.view");
  const rid = new URL(req.url).searchParams.get("requisitionId") ?? "";
  const r = await repo();
  await visibleRequisition(r, u.actor, rid);
  const evals = await r.latestEvaluations(u.cfg.tenantId, rid);
  const cands = await r.getCandidates(u.cfg.tenantId, evals.map((e) => e.candidateId));
  const vis = new Map(cands.filter((c) => canSeeCandidate(u.actor, c)).map((c) => [c.candidateId, c]));
  return NextResponse.json({ evaluations: evals.filter((e) => vis.has(e.candidateId)).map((e) => ({ ...e, candidate: view(vis.get(e.candidateId)!) })) });
});

const Body = z.object({ requisitionId: z.string().min(1) });

/**
 * POST /api/screenings — async screening of every active application in the requisition.
 * NDJSON stream: `ack` (sent before any DB call, HTTP 202), `queued`, `prepared`, one `evaluation`
 * per candidate, `summary`. Each evaluation updates the application's score/band on the board.
 */
export const POST = handle(async (req: Request) => {
  const t0 = Date.now();
  const u = await apiTenantUser(req, "screening.run");
  const { cfg, actor } = u;
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) throw new HttpError(400, "Body must be { requisitionId }");
  const runId = uid("run");
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      const ackMs = Date.now() - t0;
      send({ type: "ack", runId, status: 202, ackMs });
      try {
        const r = await repo();
        const requisition = await visibleRequisition(r, actor, body.data.requisitionId).catch(() => null);
        if (!requisition) {
          send({ type: "error", status: 404, message: "Requisition not found" });
          return;
        }
        if (requisition.status !== "open") {
          send({ type: "error", status: 409, message: "Screening runs only on open requisitions." });
          return;
        }
        const apps = (await r.listApplicationsByRequisition(cfg.tenantId, requisition.requisitionId)).filter((a) => ACTIVE_STAGES.includes(a.stage as Stage));
        const appByCand = new Map(apps.map((a) => [a.candidateId, a]));
        const candidates = await r.getCandidates(cfg.tenantId, apps.map((a) => a.candidateId));
        const byId = new Map(candidates.map((c) => [c.candidateId, c]));
        const [flags, spent] = await Promise.all([r.getFlags(cfg.tenantId), r.spentTodayUsd(cfg.tenantId)]);
        const queued = makeEvent("screening_batch_queued", cfg.tenantId, { run_id: runId, requisition_id: requisition.requisitionId, cv_count: candidates.length, ack_ms: ackMs }, { actorRole: actor.role, surface: "api", metric: "time_to_shortlist" });
        send({ type: "queued", queued: candidates.length, event: queued });
        const persist = async (e: Evaluation) => {
          const app = appByCand.get(e.candidateId);
          if (!app) return;
          await r.updateApplication(cfg.tenantId, app.applicationId, { evaluationId: e.evaluationId, score: e.score, band: e.band, aiTag: e.band === "A" ? "priority" : null });
          if (app.stage === "sourced") await r.moveApplication(cfg.tenantId, app.applicationId, "sourced", "screening", "system:ai_screening", null, `AI screened: Band ${e.band}`);
        };
        const result = await screenCandidates(
          { runId, requisition, candidates, actor },
          {
            config: cfg,
            flags,
            adapters: adaptersFor(cfg),
            spentTodayUsd: spent,
            cache: { get: (k) => r.cacheGet(k), set: (k, v) => r.cacheSet(k, v) },
            onPrepared: (info) => send({ type: "prepared", ...info }),
            onEvaluation: async (e, progress) => {
              await persist(e);
              send({ type: "evaluation", progress, evaluation: { ...e, candidate: view(byId.get(e.candidateId)!) } });
            },
          },
        );
        await r.saveEvaluations(result.evaluations);
        await r.appendEvents([queued, ...result.events]);
        await r.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: "AI_SCREENING_RUN", target: requisition.requisitionId, detail: `run=${runId} evaluated=${result.summary.evaluated} llm=${result.summary.llmCalls} cache=${result.summary.cacheHits} fallback=${result.summary.fallbacks} cost=$${result.summary.costUsd}` });
        send({ type: "summary", summary: result.summary });
      } catch (e) {
        console.error(e);
        send({ type: "error", message: "Screening failed — the run was not saved." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { status: 202, headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-run-id": runId } });
});
