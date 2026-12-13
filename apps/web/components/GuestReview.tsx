"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BAND_META, type ConfidenceBand } from "@pragmati/core/client";

interface GuestCand {
  applicationId: string;
  handle: string;
  headline: string;
  yearsExperience: number;
  skills: string[];
  score: number | null;
  band: ConfidenceBand | null;
  matched: { skill: string; page: number; snippet: string }[];
  missing: string[];
  stage: string;
  decision: { decision: string; at: string } | null;
  hold: { at: string; comment: string | null } | null;
  codility: { score: number; pass: boolean } | null;
  english: string | null;
  availability: string | null;
  pages: { page: number; text: string }[];
  redaction: { tokensMasked: number; scan: "PASS" | "FAIL"; pagesVerified: string };
}
interface Data {
  requisition: { requisitionId: string; title: string; podLabel: string | null; location: string; minYears: number; skills: string[] };
  candidates: GuestCand[];
  expiresAt: string;
  ui: { dataTenant: string; brandName: string; wordmark: string; glyph: string; whiteLabel: boolean; reviewerRole: string; orgScope: string };
}

function remaining(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "expired";
  const h = Math.floor(ms / 3600000);
  return `${h}h ${Math.floor((ms % 3600000) / 60000)}m`;
}

/**
 * Zero-login guest review portal (Guest-ReviewTokenModal target).
 * Silico: 100% white-label (Silico DS v1), split pane, Request Interview / Hold / Pass.
 * Carbon Bank: Pragmati DS v2 zero-nav packet with Approve / Request changes.
 */
export function GuestReview({ token }: { token: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [comment, setComment] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/guest/${token}`, { cache: "no-store" });
    const j = await res.json();
    if (!res.ok) setErr(j.error ?? "This link is not valid.");
    else {
      setData(j);
      setSel((s) => s ?? j.candidates[0]?.applicationId ?? null);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const c = useMemo(() => data?.candidates.find((x) => x.applicationId === sel) ?? null, [data, sel]);
  const wl = data?.ui.whiteLabel ?? false;

  async function decide(decision: "approved" | "rejected" | "hold") {
    if (!c) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/guest/${token}/decision`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationId: c.applicationId, decision, comment }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setMsg({ text: `${c.handle}: ${j.label}. Your feedback was sent to the ${wl ? "delivery pod" : "recruiter"}.`, tone: "ok" });
      setComment("");
      await load();
    } catch (e) {
      setMsg({ text: (e as Error).message, tone: "bad" });
    } finally {
      setBusy(false);
    }
  }

  const tenantAttr = data?.ui.dataTenant ?? "pragmati";
  if (err || !data)
    return (
      <div className="guest-shell" data-tenant={tenantAttr}>
        <div className="guest-top"><span className="wm">Shortlist review</span></div>
        <main className="page" style={{ maxWidth: 720 }}>{err ? <div className="flash bad">{err}</div> : <div className="card empty">Loading shortlist…</div>}</main>
      </div>
    );

  const open = c && !c.decision && c.stage === "in_review";
  return (
    <div className="guest-shell" data-tenant={tenantAttr}>
      <header className="guest-top">
        <span className="glyph" style={{ width: 28, height: 28 }}>{data.ui.glyph}</span>
        <span className="wm">{data.ui.brandName} {data.ui.wordmark}</span>
        <span className="small" style={{ opacity: 0.8 }}>Prepared for {data.requisition.podLabel ? <strong>{data.requisition.podLabel}</strong> : "review"} · {data.requisition.title}</span>
      </header>
      <div className="govstrip" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0 }}>
        <span>Scoped read-only shortlist · Expires in {remaining(data.expiresAt)}</span>
        <span>{wl ? "Candidate identity & contact info stripped server-side (anti-poaching & GDPR)" : "Legal name, national ID & compensation masked per Decree 13"}</span>
        <span className="mono small">0% HTTP 403 · passwordless link</span>
      </div>
      <div className="guest-split">
        <aside className="guest-list" aria-label="Candidates">
          {data.candidates.map((x) => (
            <button key={x.applicationId} className={`guest-item ${x.applicationId === sel ? "on" : ""}`} onClick={() => setSel(x.applicationId)}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{x.handle}</strong>
                {x.band ? <span className={`band ${x.band}`}>{x.score?.toFixed(2)}</span> : <span className="chip">Not scored</span>}
              </div>
              <div className="small muted">{x.headline} · {x.yearsExperience} yrs</div>
              <div className="row small" style={{ marginTop: 4 }}>
                {x.availability && <span className="chip bench">{x.availability}</span>}
                {x.codility && <span className={`chip ${x.codility.pass ? "ok" : "bad"}`}>Codility {x.codility.score}/100</span>}
                {x.english && <span className="chip brand">English {x.english}</span>}
                {x.decision && <span className={`chip ${x.decision.decision === "approved" ? "ok" : "bad"}`}>{x.decision.decision === "approved" ? (wl ? "Interview requested" : "Approved") : wl ? "Passed" : "Declined"}</span>}
                {!x.decision && x.hold && <span className="chip warn">On hold</span>}
              </div>
            </button>
          ))}
        </aside>
        <section style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div className="guest-detail">
            {msg && <div className={`flash ${msg.tone}`} role="status">{msg.text}</div>}
            {c && (
              <>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <h2>{c.handle} · {c.headline}</h2>
                    <div className="small muted">{c.yearsExperience} yrs · {c.skills.slice(0, 8).join(", ")}</div>
                  </div>
                  <span className={`chip ${c.redaction.scan === "PASS" ? "redacted" : "bad"}`}>Server-side redacted · residual PII scan {c.redaction.scan}</span>
                </div>
                <div className="card card-b stack" style={{ borderLeft: "3px solid var(--prg-ai-accent)" }}>
                  <div className="row">
                    {c.band ? <span className={`band ${c.band}`}>{c.score?.toFixed(2)} · {BAND_META[c.band].label}</span> : <span className="chip">Not AI-screened</span>}
                    <span className="chip ai">Evidence-cited · decision support only</span>
                  </div>
                  {c.matched.map((m, i) => (
                    <div key={i} className="ev"><strong>{i + 1}. {m.skill}</strong> <span className="src mono">source: blind profile p.{m.page}</span><div>“{m.snippet}”</div></div>
                  ))}
                  {c.missing.length > 0 && <div className="flash warn" style={{ margin: 0 }}><strong>Missing signals:</strong> {c.missing.join(", ")}</div>}
                </div>
                <div className="card card-b stack">
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>{wl ? `${data.ui.brandName} blind technical profile` : "Redacted CV"}</strong>
                    <span className="chip mono">{c.redaction.pagesVerified} pages verified</span>
                  </div>
                  {c.pages.length ? c.pages.map((p) => <div key={p.page} className="cvpage">{p.text}</div>) : <div className="flash bad">Profile withheld: the residual PII check did not pass. The delivery team has been notified.</div>}
                </div>
                {open && (
                  <label className="field">
                    <span>{data.ui.reviewerRole} feedback {wl ? "(one line — required to pass)" : "(logged to the audit trail)"}</span>
                    <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={wl ? "e.g. Strong Go, but needs more Kafka at scale" : "Structured review note…"} />
                  </label>
                )}
              </>
            )}
          </div>
          <div className="guest-sticky">
            <span className="small muted" style={{ flex: 1 }}>Viewing as: <strong>{data.ui.reviewerRole}</strong> · no account required</span>
            {c && open ? (
              wl ? (
                <>
                  <button className="btn" disabled={busy} onClick={() => decide("rejected")}>Pass (log reason)</button>
                  <button className="btn" disabled={busy} onClick={() => decide("hold")}>Hold / keep in pool</button>
                  <button className="btn primary" disabled={busy} onClick={() => decide("approved")}>Request interview</button>
                </>
              ) : (
                <>
                  <button className="btn" disabled={busy} onClick={() => decide("rejected")}>Decline</button>
                  <button className="btn" disabled={busy} onClick={() => decide("hold")}>Request changes / hold</button>
                  <button className="btn primary" disabled={busy} onClick={() => decide("approved")}>Approve candidate</button>
                </>
              )
            ) : (
              <span className="chip">{c?.decision ? "Decision recorded" : "No longer awaiting review"}</span>
            )}
          </div>
        </section>
      </div>
      <footer className="wl-footer">{data.ui.brandName} {data.ui.wordmark}</footer>
    </div>
  );
}
