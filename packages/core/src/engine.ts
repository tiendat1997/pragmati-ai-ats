/**
 * SHARED CORE — the "Aha!" screening pipeline. Identical code for every tenant.
 *
 *   RBAC pre-filter → full multi-page extraction → PII redaction → injection sandbox
 *   → content-hash cache → Tier-1 deterministic score (all) → LLM re-rank (top-K only,
 *   behind kill-switch + circuit breaker + cost cap) → rubric validation & grounding
 *   → governed confidence band + HITL gate → telemetry + audit.
 */
import { BAND_META, toBand } from "./bands.ts";
import { breakerFor } from "./circuit.ts";
import type { TenantConfig } from "./config.ts";
import { sha256, uid } from "./crypto.ts";
import { canSpend, estimateTokens, llmCostUsd } from "./finops.ts";
import { scanAndSanitize } from "./injection.ts";
import { redactPII } from "./pii.ts";
import type { TenantAdapters } from "./ports.ts";
import { canSeeCandidate } from "./rbac.ts";
import { validateRubric } from "./rubric.ts";
import { deterministicScore } from "./scoring.ts";
import { makeEvent } from "./telemetry.ts";
import type {
  Actor,
  Candidate,
  ConfidenceBand,
  CvPage,
  Evaluation,
  FeatureFlags,
  GuardrailHit,
  Requisition,
  TelemetryEvent,
} from "./types.ts";

export interface CachedScore {
  score: number;
  matchedSkills: string[];
  missing: string[];
  modelVersion: string;
  promptHash: string;
}

export interface ScreeningDeps {
  config: TenantConfig;
  flags: FeatureFlags;
  adapters: TenantAdapters;
  cache: { get(key: string): Promise<CachedScore | null>; set(key: string, v: CachedScore): Promise<void> };
  spentTodayUsd: number;
  llmTimeoutMs?: number;
  /** Called as each candidate is scored — lets the API stream results incrementally. */
  onEvaluation?: (e: Evaluation, progress: { done: number; total: number }) => void | Promise<void>;
  onPrepared?: (info: { total: number; excludedByRbac: number; topK: number }) => void | Promise<void>;
}

export interface ScreeningSummary {
  runId: string;
  requested: number;
  evaluated: number;
  excludedByRbac: number;
  llmCalls: number;
  cacheHits: number;
  fallbacks: number;
  guardrailHits: number;
  costUsd: number;
  costPerEvalUsd: number;
  durationMs: number;
  bandCounts: Record<ConfidenceBand, number>;
  circuit: string;
  aiEnabled: boolean;
}

export interface ScreeningResult {
  evaluations: Evaluation[];
  events: TelemetryEvent[];
  summary: ScreeningSummary;
}

const PROMPT_VERSION = "talentflow-rerank-v2.1"; // bumping this invalidates the cache by design

function joinPages(pages: CvPage[]) {
  return pages.map((p) => `--- page ${p.page} ---\n${p.text}`).join("\n");
}

export async function screenCandidates(
  args: { runId?: string; requisition: Requisition; candidates: Candidate[]; actor: Actor },
  deps: ScreeningDeps,
): Promise<ScreeningResult> {
  const t0 = Date.now();
  const runId = args.runId ?? uid("run");
  const { requisition: req, actor } = args;
  const { config, flags, adapters } = deps;
  const events: TelemetryEvent[] = [];
  const emit = (name: string, props: TelemetryEvent["properties"], metric?: TelemetryEvent["metric"]) =>
    events.push(makeEvent(name, req.tenantId, { run_id: runId, requisition_id: req.requisitionId, ...props }, { actorRole: actor.role, surface: "worker", metric }));

  // 1) Pre-retrieval RBAC / pod isolation — out-of-scope CVs never reach a prompt.
  const inScope = args.candidates.filter((c) => canSeeCandidate(actor, c));
  const excludedByRbac = args.candidates.length - inScope.length;
  if (excludedByRbac > 0) {
    emit("guardrail_triggered", { guardrail: "rbac_prefilter", excluded: excludedByRbac }, "guardrail");
  }

  const jdHash = sha256(JSON.stringify({ t: req.title, s: req.skills, y: req.minYears }));
  const skillKeys = req.skills.map((s) => s.skill);
  const breaker = breakerFor(req.tenantId);

  // 2–5) Prepare every candidate deterministically ($0).
  const prepared = inScope.map((c) => {
    const guardrails: GuardrailHit[] = [];
    const unreadable = c.pages.filter((p) => !p.text.trim()).length;
    const redactedPages = c.pages.map((p) => ({ page: p.page, text: redactPII(p.text, { names: [c.fullName] }).text }));
    const full = redactPII(joinPages(c.pages), { names: [c.fullName] });
    if (full.totalRedactions > 0) {
      guardrails.push({ type: "pii_redacted", detail: full.findings.map((f) => `${f.type}×${f.count}`).join(", "), count: full.totalRedactions });
    }
    const inj = scanAndSanitize(full.text);
    if (inj.detected) {
      guardrails.push({ type: "prompt_injection_neutralized", detail: `Removed ${inj.linesRemoved} untrusted instruction line(s): ${inj.patterns.join(", ")}`, count: inj.linesRemoved });
    }
    if (unreadable > 0) {
      guardrails.push({ type: "partial_extraction", detail: `${unreadable} of ${c.pages.length} pages unreadable (scanned image?) — manual review`, count: unreadable });
    }
    // Score on the sanitised text so injected lines can't fake skills either.
    const cleanPages = redactedPages.map((p) => ({ page: p.page, text: scanAndSanitize(p.text).body }));
    const det = deterministicScore(cleanPages, req.skills, req.minYears, c.yearsExperience);
    const cvHash = sha256(c.pages.map((p) => p.text).join("\n"));
    const cacheKey = sha256(`${jdHash}:${cvHash}:${PROMPT_VERSION}`);
    return {
      c,
      guardrails,
      det,
      sanitized: inj.sanitized,
      injection: inj.detected,
      unreadable,
      chars: c.pages.reduce((s, p) => s + p.text.length, 0),
      cacheKey,
      cvHash,
    };
  });

  // 6) Tier-1 ranking, LLM re-rank only on top-K.
  const ranked = [...prepared].sort((a, b) => b.det.score - a.det.score);
  const topK = new Set(ranked.slice(0, Math.max(0, flags.llm_rerank_top_k)).map((p) => p.c.candidateId));

  await deps.onPrepared?.({ total: ranked.length, excludedByRbac, topK: topK.size });
  const aiEnabled = flags.ai_screening_enabled;
  if (!aiEnabled) emit("guardrail_triggered", { guardrail: "kill_switch", state: "ai_disabled_for_tenant" }, "guardrail");

  let spent = deps.spentTodayUsd;
  let llmCalls = 0;
  let cacheHits = 0;
  let fallbacks = 0;
  let costUsd = 0;
  const evaluations: Evaluation[] = [];

  for (const p of ranked) {
    const ts = Date.now();
    let score = p.det.score;
    let path: Evaluation["path"] = "deterministic_prefilter";
    let modelVersion = "tier1-bm25-skilltaxonomy-v3";
    let promptHash = "n/a";
    let matched = p.det.matched;
    let missing = p.det.missing;
    let cost = 0;
    const guardrails = [...p.guardrails];

    if (topK.has(p.c.candidateId) && p.unreadable === 0) {
      const cached = await deps.cache.get(p.cacheKey);
      if (cached) {
        cacheHits++;
        path = "cache";
        score = cached.score;
        modelVersion = cached.modelVersion;
        promptHash = cached.promptHash;
        matched = p.det.matched.filter((m) => cached.matchedSkills.includes(m.skill));
        missing = cached.missing;
      } else if (!aiEnabled) {
        path = "deterministic_fallback";
        fallbacks++;
        guardrails.push({ type: "kill_switch", detail: "AI screening disabled for this tenant — deterministic scorer only" });
      } else if (!breaker.allow()) {
        path = "deterministic_fallback";
        fallbacks++;
        guardrails.push({ type: "circuit_open", detail: "DETERMINISTIC_FALLBACK_ACTIVE — PENDING_HITL_VERIFICATION" });
      } else {
        const estIn = estimateTokens(p.sanitized) + 400;
        const estCost = llmCostUsd(estIn, 250);
        if (!canSpend({ spentTodayUsd: spent, dailyBudgetUsd: flags.daily_ai_budget_usd }, estCost)) {
          path = "deterministic_fallback";
          fallbacks++;
          guardrails.push({ type: "cost_cap_enforced", detail: `Daily AI budget $${flags.daily_ai_budget_usd.toFixed(2)} reached — LLM skipped` });
        } else {
          try {
            const res = await adapters.llm.rerank(
              { requisition: req, sanitizedCv: p.sanitized, deterministicScore: p.det.score, candidateRef: p.c.candidateId },
              { timeoutMs: deps.llmTimeoutMs ?? 2500, forceFailure: flags.simulate_llm_outage },
            );
            llmCalls++;
            cost = llmCostUsd(res.inputTokens, res.outputTokens);
            spent += cost;
            promptHash = sha256(`${PROMPT_VERSION}:${p.sanitized.length}:${jdHash}`).slice(0, 16);
            const check = validateRubric(res.raw, skillKeys);
            if (!check.ok) {
              breaker.record(true); // the call worked; the output didn't
              path = "deterministic_fallback";
              fallbacks++;
              guardrails.push({ type: "rubric_validation_failed", detail: `${check.reason} — LLM output discarded` });
              // Negative cache: never pay twice for an output we already rejected for this exact content.
              await deps.cache.set(p.cacheKey, { score: p.det.score, matchedSkills: p.det.matched.map((m) => m.skill), missing: p.det.missing, modelVersion: "tier1 (LLM output rejected)", promptHash });
            } else {
              breaker.record(true);
              path = "llm_rerank";
              modelVersion = res.modelVersion;
              // Grounding: keep only claims we can cite to a CV span (3-part provenance rule).
              const grounded = p.det.matched.filter((m) => check.value.matched_skills.map((s) => s.toLowerCase()).includes(m.skill.toLowerCase()));
              // Anchor: the LLM may adjust within ±0.15 of the evidence-based score, never beyond.
              score = Math.round(Math.min(p.det.score + 0.15, Math.max(p.det.score - 0.15, check.value.match_score)) * 100) / 100;
              matched = grounded;
              missing = Array.from(new Set([...p.det.missing, ...check.value.missing_skills]));
              await deps.cache.set(p.cacheKey, { score, matchedSkills: grounded.map((g) => g.skill), missing, modelVersion, promptHash });
            }
          } catch (err) {
            breaker.record(false);
            path = "deterministic_fallback";
            fallbacks++;
            guardrails.push({ type: "llm_timeout", detail: `LLM call failed (${(err as Error).message}) — deterministic fallback, no 504` });
          }
        }
      }
    }

    let band = toBand(score, config.bands, p.unreadable > 0);
    if (p.injection && band === "A") band = "B"; // injected CVs can never auto-tag; human must verify
    if (path === "deterministic_fallback" && band === "A") band = "B"; // pending HITL verification

    const ev: Evaluation = {
      evaluationId: uid("eval"),
      runId,
      tenantId: req.tenantId,
      requisitionId: req.requisitionId,
      candidateId: p.c.candidateId,
      score,
      band,
      bandLabel: BAND_META[band].label,
      path,
      modelVersion,
      promptHash,
      contentHash: p.cvHash.slice(0, 16),
      matched,
      missing,
      extraction: { pagesParsed: p.c.pages.length - p.unreadable, pagesTotal: p.c.pages.length, chars: p.chars, truncated: false },
      guardrails,
      costUsd: Math.round(cost * 100000) / 100000,
      latencyMs: Date.now() - ts,
      requiresHumanAction: BAND_META[band].hitl,
      createdAt: new Date().toISOString(),
    };
    costUsd += cost;
    evaluations.push(ev);
    await deps.onEvaluation?.(ev, { done: evaluations.length, total: ranked.length });

    emit("candidate_scored", { candidate_id: ev.candidateId, band, score, path, cost_usd: ev.costUsd, pages: ev.extraction.pagesTotal, chars: ev.extraction.chars }, "cost_per_eval");
    for (const g of guardrails) emit("guardrail_triggered", { candidate_id: ev.candidateId, guardrail: g.type, count: g.count ?? 1 }, "guardrail");
    if (path === "deterministic_fallback") emit("fallback_activated", { candidate_id: ev.candidateId, reason: guardrails.at(-1)?.type ?? "unknown" }, "guardrail");
  }

  const bandCounts = { A: 0, B: 0, C: 0, D: 0 } as Record<ConfidenceBand, number>;
  evaluations.forEach((e) => bandCounts[e.band]++);
  const summary: ScreeningSummary = {
    runId,
    requested: args.candidates.length,
    evaluated: evaluations.length,
    excludedByRbac,
    llmCalls,
    cacheHits,
    fallbacks,
    guardrailHits: evaluations.reduce((s, e) => s + e.guardrails.length, 0) + (excludedByRbac ? 1 : 0),
    costUsd: Math.round(costUsd * 100000) / 100000,
    costPerEvalUsd: evaluations.length ? Math.round((costUsd / evaluations.length) * 100000) / 100000 : 0,
    durationMs: Date.now() - t0,
    bandCounts,
    circuit: breaker.state(),
    aiEnabled,
  };
  emit(
    "screening_batch_completed",
    {
      evaluated: summary.evaluated,
      llm_calls: llmCalls,
      cache_hits: cacheHits,
      fallbacks,
      cost_usd: summary.costUsd,
      cost_per_eval_usd: summary.costPerEvalUsd,
      duration_ms: summary.durationMs,
      band_a: bandCounts.A,
      band_b: bandCounts.B,
      band_c: bandCounts.C,
      band_d: bandCounts.D,
      circuit: summary.circuit,
    },
    "time_to_shortlist",
  );
  return { evaluations, events, summary };
}
