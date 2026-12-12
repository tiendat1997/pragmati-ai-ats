"use client";
import { useCallback, useEffect, useState } from "react";
import { BAND_META, type ConfidenceBand } from "@pragmati/core/client";
import { TENANTS } from "@pragmati/tenants";
import { themeVars } from "@/lib/theme";

interface GuestCand {
  applicationId: string;
  stage: string;
  candidateId: string;
  displayName: string;
  headline: string;
  yearsExperience: number;
  score: number | null;
  band: ConfidenceBand | null;
  matched: { skill: string; page: number; snippet: string }[];
  missing: string[];
  decision: { decision: string; at: string } | null;
}
interface Data {
  requisition: { requisitionId: string; title: string; podId?: string; location: string; minYears: number; skills: string[] };
  candidates: GuestCand[];
  expiresAt: string;
  brand: string;
}

/** External, seat-less review portal (Guest-ReviewTokenModal target). No login, no HCM seat. */
export function GuestReview({ token }: { token: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/guest/${token}`, { cache: "no-store" });
    const j = await res.json();
    if (!res.ok) setErr(j.error ?? "This link is not valid.");
    else setData(j);
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(applicationId: string, decision: "approved" | "rejected") {
    setBusy(applicationId);
    try {
      const res = await fetch(`/api/guest/${token}/decision`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationId, decision }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setMsg(decision === "approved" ? (j.authorized ? "Thanks — approved. The recruiter has been cleared to make the offer." : "Thanks — your approval was recorded.") : "Thanks — your decision was recorded and returned to the recruiter.");
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const cfg = TENANTS.silico.theme.brandName === data?.brand ? TENANTS.silico : TENANTS.carbon_bank;

  return (
    <div style={{ ...themeVars(cfg), minHeight: "100vh", background: "var(--surface-alt)" }}>
      <header className="topbar">
        <span className="brand">
          <span className="glyph">{cfg.theme.logoGlyph}</span>
          <span>
            {cfg.theme.brandName} · Client Shortlist Review
            <small>Secure guest access · no account required</small>
          </span>
        </span>
      </header>
      <main className="page" style={{ maxWidth: 980 }}>
        {err && <div className="card card-b">⚠ {err}</div>}
        {!data && !err && <div className="card empty">Loading shortlist…</div>}
        {data && (
          <div className="stack">
            <div className="contextbar" style={{ borderRadius: 8, border: "1px solid var(--border)" }}>
              <span className="chip lock">🔒 Read-only client pod review</span>
              <span>Expires {new Date(data.expiresAt).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })} ICT.</span>
              <span>Candidate legal names, contact details and compensation are masked per Decree 13 / GDPR.</span>
            </div>
            <div className="card card-b">
              <div className="kicker">{data.requisition.requisitionId}{data.requisition.podId ? ` · ${data.requisition.podId}` : ""}</div>
              <h2 style={{ marginTop: 4 }}>{data.requisition.title}</h2>
              <div className="row small" style={{ marginTop: 8 }}>
                <span className="chip">📍 {data.requisition.location}</span>
                <span className="chip">≥ {data.requisition.minYears} yrs</span>
                {data.requisition.skills.map((s) => <span key={s} className="chip">{s}</span>)}
              </div>
            </div>
            {msg && <div className="card card-b" role="status">✅ {msg}</div>}
            {data.candidates.map((c) => (
              <div key={c.candidateId} className="card card-b">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <strong>{c.displayName}</strong> <span className="muted">· {c.headline} · {c.yearsExperience} yrs</span>
                  </div>
                  {c.band ? <span className={`band ${c.band}`}>{BAND_META[c.band].label} · {c.score?.toFixed(2)}</span> : <span className="chip">Not AI-screened</span>}
                </div>
                <div style={{ marginTop: 8 }}>
                  {c.matched.map((m, i) => (
                    <div key={i} className="ev"><strong>{m.skill}</strong> <span className="src">(CV page {m.page})</span> — “{m.snippet}”</div>
                  ))}
                  {c.missing.map((m) => <div key={m} className="ev miss">Not evidenced: {m}</div>)}
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  {c.decision || c.stage !== "in_review" ? (
                    <span className={`chip ${c.decision?.decision === "approved" ? "ok" : c.decision ? "bad" : ""}`}>{c.decision ? `Decision: ${c.decision.decision}` : "No longer awaiting review"}</span>
                  ) : (
                    <>
                      <button className="btn primary" disabled={busy === c.applicationId} onClick={() => decide(c.applicationId, "approved")}>Approve for interview</button>
                      <button className="btn" disabled={busy === c.applicationId} onClick={() => decide(c.applicationId, "rejected")}>Not a fit</button>
                    </>
                  )}
                </div>
              </div>
            ))}
            <p className="small muted">AI scores are decision support only. Every shortlist on this page was confirmed by a human recruiter before sharing.</p>
          </div>
        )}
      </main>
    </div>
  );
}
