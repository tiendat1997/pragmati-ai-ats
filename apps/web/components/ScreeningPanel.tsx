"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BASELINE, FINOPS_LADDER, type ConfidenceBand } from "@pragmati/core/client";
import { fmtMs, fmtUsd, streamNdjson } from "@/lib/client";
import { EvidenceCard, type EvalView } from "./EvidenceCard";

interface Summary {
  evaluated: number;
  excludedByRbac: number;
  llmCalls: number;
  cacheHits: number;
  fallbacks: number;
  costUsd: number;
  costPerEvalUsd: number;
  durationMs: number;
  bandCounts: Record<ConfidenceBand, number>;
  circuit: string;
  aiEnabled: boolean;
}

/**
 * ATS-AsyncBatchDrawer: runs async AI screening for every active candidate of a requisition,
 * streams results as they're scored, then refreshes the pipeline (scores/bands on the cards).
 */
export function ScreeningPanel({ requisitionId, canRun, candidateCount, topK, aiEnabled, costTarget, finops = "full" }: { requisitionId: string; canRun: boolean; candidateCount: number; topK: number; aiEnabled: boolean; costTarget: number; tenant: string; finops?: "full" | "quiet" }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<EvalView[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; ackMs?: number }>({ done: 0, total: 0 });
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"all" | ConfidenceBand>("all");

  useEffect(() => {
    fetch(`/api/screenings?requisitionId=${encodeURIComponent(requisitionId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { evaluations: [] }))
      .then((j) => setRows(j.evaluations ?? []))
      .catch(() => {});
  }, [requisitionId]);

  async function run() {
    setRunning(true);
    setError(null);
    setSummary(null);
    setRows([]);
    setProgress({ done: 0, total: candidateCount });
    try {
      await streamNdjson("/api/screenings", { requisitionId }, (line) => {
        if (line.type === "ack") setProgress((p) => ({ ...p, ackMs: line.ackMs as number }));
        else if (line.type === "prepared") setProgress((p) => ({ ...p, total: line.total as number }));
        else if (line.type === "evaluation") {
          setRows((prev) => [...prev, line.evaluation as EvalView]);
          setProgress((p) => ({ ...p, ...(line.progress as { done: number; total: number }) }));
        } else if (line.type === "summary") setSummary(line.summary as Summary);
        else if (line.type === "error") setError(String(line.message));
      });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const sorted = useMemo(() => [...rows].sort((a, b) => b.score - a.score), [rows]);
  const counts = sorted.reduce<Record<string, number>>((a, e) => ((a[e.band] = (a[e.band] ?? 0) + 1), a), {});
  const shown = sorted.filter((e) => tab === "all" || e.band === tab);

  return (
    <div className="stack">
      <div className="card card-b">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <strong>AI screening</strong>
            <div className="small muted">
              Every CV is scored on the full document by the deterministic skill matcher ($0); only the top {topK} are re-ranked by the LLM. PII is redacted and injected instructions are removed before any model call. Repeat runs reuse cached scores. Nothing is rejected automatically.
            </div>
          </div>
          {canRun && (
            <button className="btn primary lg" onClick={run} disabled={running || candidateCount === 0}>
              {running ? "Screening…" : `▶ Screen ${candidateCount} active candidates`}
            </button>
          )}
        </div>
        {!aiEnabled && <div className="flash bad">AI is switched off for your organisation — results use the deterministic scorer and need human verification.</div>}
        {error && <div className="flash bad">{error}</div>}
        {(running || summary) && (
          <>
            <div className="small muted" style={{ marginTop: 10 }}>
              {progress.ackMs !== undefined && <>Accepted (HTTP 202) in <strong>{fmtMs(progress.ackMs)}</strong> · </>}
              {running ? `Batch queued (${progress.done}/${progress.total} CVs scored). Results stream in; safe to navigate away.` : "Batch complete — scores and bands are now on the pipeline cards."}
            </div>
            <div className="progress" style={{ margin: "8px 0" }}>
              <div style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : summary ? 100 : 0}%` }} />
            </div>
          </>
        )}
        {summary && finops === "quiet" && (
          <div className="row">
            <span className="finops quiet" title="Recruiter FinOps silence: spend is tracked for admins in the Inspector, never shown as a popup"><span className="dot" />Instant cached · {summary.cacheHits}/{summary.evaluated} reused · {fmtMs(summary.durationMs)}</span>
          </div>
        )}
        {summary && finops === "full" && (
          <div className="metrics">
            <M k="CVs evaluated" v={String(summary.evaluated)} d={summary.excludedByRbac ? `${summary.excludedByRbac} hidden by policy` : "full multi-page parse"} />
            <M k="LLM calls (top-K)" v={String(summary.llmCalls)} d={`${Math.max(0, summary.evaluated - summary.llmCalls - summary.cacheHits)} at $0 (Tier-1)`} />
            <M k="Cache hits" v={String(summary.cacheHits)} d="$0 re-use" />
            <M k="Fallbacks" v={String(summary.fallbacks)} d={`circuit ${summary.circuit}`} />
            <M k="Cost per evaluation" v={fmtUsd(summary.costPerEvalUsd, 5)} d={`target ≤ $${costTarget.toFixed(2)} (cached $${FINOPS_LADDER.cachedPerEvalTargetUsd})`} />
            <M k="Batch cost" v={fmtUsd(summary.costUsd, 4)} d={`baseline $${BASELINE.costPerRunUsd}/run · gate ≤ $${FINOPS_LADDER.dealDeskGatePerRunUsd}/run`} />
            <M k="Time to ranked list" v={fmtMs(summary.durationMs)} />
          </div>
        )}
      </div>
      <div className="card">
        <div className="card-h">
          <strong>Latest AI evaluations</strong>
          <span className="small muted">— decision support with cited evidence; move candidates on the Pipeline tab</span>
          <span className="spacer" />
          <div className="tabs">
            {(["all", "A", "B", "C", "D"] as const).map((b) => (
              <button key={b} className={`tab ${tab === b ? "on" : ""}`} onClick={() => setTab(b)}>
                {b === "all" ? `All ${sorted.length}` : `${b} · ${counts[b] ?? 0}`}
              </button>
            ))}
          </div>
        </div>
        <div className="card-b">
          {shown.length === 0 && <div className="empty">No evaluations yet.</div>}
          {shown.slice(0, 80).map((e) => <EvidenceCard key={e.evaluationId} e={e} canDecide={false} />)}
        </div>
      </div>
    </div>
  );
}

function M({ k, v, d }: { k: string; v: string; d?: string }) {
  return (
    <div className="metric">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {d && <div className="d muted">{d}</div>}
    </div>
  );
}
