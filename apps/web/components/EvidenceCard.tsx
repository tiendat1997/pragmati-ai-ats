"use client";
import { useState } from "react";
import { BAND_META, type Evaluation } from "@pragmati/core/client";
import { fmtUsd } from "@/lib/client";

export interface CandidateViewC {
  candidateId: string;
  displayName: string;
  masked: boolean;
  headline: string;
  yearsExperience: number;
  location: string;
  source: string;
  podId?: string;
  pages: number;
  chars: number;
}
export type EvalView = Evaluation & { candidate: CandidateViewC };

const PATH_LABEL: Record<Evaluation["path"], { label: string; cls: string; tip: string }> = {
  llm_rerank: { label: "LLM re-rank (top-K)", cls: "info", tip: "Tier-1 shortlisted it, then the LLM re-ranked it within ±0.15 of the evidence score" },
  cache: { label: "Cached · $0.00 LLM cost", cls: "ok", tip: "Content-hash hit (JD hash + CV hash + prompt version)" },
  deterministic_prefilter: { label: "Tier-1 only · $0", cls: "", tip: "Below the top-K cut — scored by the deterministic skill matcher" },
  deterministic_fallback: { label: "DETERMINISTIC_FALLBACK — PENDING HITL", cls: "warn", tip: "LLM unavailable, disabled, over budget, or output rejected" },
};

const GUARD_LABEL: Record<string, { label: string; cls: string }> = {
  pii_redacted: { label: "PII redacted pre-inference", cls: "lock" },
  prompt_injection_neutralized: { label: "Prompt injection neutralised", cls: "bad" },
  rubric_validation_failed: { label: "LLM output rejected (rubric)", cls: "warn" },
  cost_cap_enforced: { label: "Cost cap enforced", cls: "warn" },
  circuit_open: { label: "Circuit open → fallback", cls: "warn" },
  kill_switch: { label: "AI kill-switch", cls: "bad" },
  llm_timeout: { label: "LLM timeout → fallback", cls: "warn" },
  partial_extraction: { label: "Partial extraction", cls: "warn" },
};

export function EvidenceCard({
  e,
  flash,
  canDecide,
  onDecide,
  onExpand,
}: {
  e: EvalView;
  flash?: boolean;
  canDecide: boolean;
  onDecide?: (status: "shortlisted" | "hold" | "rejected", reason?: string) => Promise<void>;
  onExpand?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<null | "shortlisted" | "rejected">(null);
  const [busy, setBusy] = useState(false);
  const meta = BAND_META[e.band];
  const path = PATH_LABEL[e.path];
  const override = e.band === "C" || e.band === "D";

  async function decide(status: "shortlisted" | "hold" | "rejected") {
    const needs = status === "rejected" || (status === "shortlisted" && override);
    if (needs && pending !== status) {
      setPending(status);
      setOpen(true);
      return;
    }
    setBusy(true);
    try {
      await onDecide?.(status, needs ? reason : undefined);
      setPending(null);
      setReason("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`cand ${flash ? "pulse" : ""}`}>
      <div
        className="cand-h"
        onClick={() => {
          setOpen(!open);
          if (!open) onExpand?.();
        }}
        role="button"
        aria-expanded={open}
      >
        <div className="score" style={{ color: meta.color }}>{e.score.toFixed(2)}</div>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 6 }}>
            <strong>{e.candidate.displayName}</strong>
            <span className="muted small">· {e.candidate.headline}</span>
          </div>
          <div className="row small" style={{ marginTop: 4, gap: 5 }}>
            <span className={`chip ${path.cls}`} title={path.tip}>{path.label}</span>
            <span className={`chip ${e.extraction.pagesParsed < e.extraction.pagesTotal ? "warn" : ""}`} title="CV-INGEST-BADGE — full document, no silent truncation">
              Parsed {e.extraction.pagesParsed}/{e.extraction.pagesTotal} pages ({e.extraction.chars.toLocaleString()} chars)
            </span>
            {e.guardrails.map((g, i) => (
              <span key={i} className={`chip ${GUARD_LABEL[g.type]?.cls ?? ""}`} title={g.detail}>
                {GUARD_LABEL[g.type]?.label ?? g.type}
                {g.count && g.count > 1 ? ` ×${g.count}` : ""}
              </span>
            ))}
            {e.decision && <span className={`chip ${e.decision.status === "shortlisted" ? "ok" : e.decision.status === "rejected" ? "bad" : ""}`}>✔ {e.decision.status} by human</span>}
          </div>
        </div>
        <span className={`band ${e.band}`} title={meta.action}>
          Band {e.band} · {meta.label}
        </span>
      </div>
      {open && (
        <div className="cand-b">
          <div>
            <div className="kicker">Evidence — claim · source span · snippet</div>
            {e.matched.length === 0 && <p className="muted small">No requirement could be cited to a CV span.</p>}
            {e.matched.map((m, i) => (
              <div key={i} className="ev">
                <div><strong>{m.claim}</strong></div>
                <div className="src">CV page {m.page}, chars {m.charStart}–{m.charEnd}</div>
                <div>“{m.snippet}”</div>
              </div>
            ))}
            {e.missing.length > 0 && (
              <>
                <div className="kicker" style={{ marginTop: 10 }}>Counter-evidence / missing signals</div>
                {e.missing.map((m) => (
                  <div key={m} className="ev miss">Requirement “{m}” not found anywhere in the {e.extraction.pagesTotal}-page CV</div>
                ))}
              </>
            )}
          </div>
          <div className="stack">
            <div>
              <div className="kicker">Governance</div>
              <div className="row small" style={{ marginTop: 6 }}>
                <span className="chip lock">🔒 Tenant + Pod + Tier verified (pre-retrieval)</span>
              </div>
              <table className="t small" style={{ marginTop: 6 }}>
                <tbody>
                  <tr><td className="muted">Automated action</td><td>{meta.action}</td></tr>
                  <tr><td className="muted">HITL gate</td><td>{e.requiresHumanAction}</td></tr>
                  <tr><td className="muted">Model</td><td className="mono">{e.modelVersion}</td></tr>
                  <tr><td className="muted">Prompt hash</td><td className="mono">{e.promptHash}</td></tr>
                  <tr><td className="muted">Content hash</td><td className="mono">{e.contentHash}</td></tr>
                  <tr><td className="muted">LLM cost</td><td>{fmtUsd(e.costUsd, 5)}</td></tr>
                </tbody>
              </table>
              {e.guardrails.length > 0 && (
                <div className="small" style={{ marginTop: 6 }}>
                  {e.guardrails.map((g, i) => (
                    <div key={i}>• <strong>{GUARD_LABEL[g.type]?.label ?? g.type}:</strong> {g.detail}</div>
                  ))}
                </div>
              )}
            </div>
            {canDecide && (
              <div>
                <div className="kicker">Human decision (AI never rejects)</div>
                {pending && (
                  <textarea
                    className="reason"
                    placeholder={pending === "rejected" ? "Reason code (≥ 20 chars), e.g. 'Missing mandatory Circular 09 experience'" : "Override justification (≥ 20 chars) for advancing a Band C/D candidate"}
                    value={reason}
                    onChange={(ev) => setReason(ev.target.value)}
                  />
                )}
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="btn sm primary" disabled={busy || (pending === "shortlisted" && reason.trim().length < 20)} onClick={() => decide("shortlisted")}>
                    {override ? "Override → shortlist" : "Confirm shortlist"}
                  </button>
                  <button className="btn sm" disabled={busy} onClick={() => decide("hold")}>Hold</button>
                  <button className="btn sm danger" disabled={busy || (pending === "rejected" && reason.trim().length < 20)} onClick={() => decide("rejected")}>Reject…</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
