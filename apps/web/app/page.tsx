import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { IMPACT_STATEMENTS, marginUplift, sharedCoreReport } from "@pragmati/core/client";
import { TENANTS } from "@pragmati/tenants";

export const dynamic = "force-dynamic";

export default async function Overview() {
  if (await getSessionUser()) redirect("/dashboard");
  const platform = sharedCoreReport("platform");
  const m = { silico: marginUplift("silico"), carbon_bank: marginUplift("carbon_bank") };
  return (
    <div style={{ minHeight: "100vh" }}>
      <header className="topbar">
        <span className="brand">
          <span className="glyph">P</span>
          <span>
            Pragmati TalentFlow AI-Native ATS
            <small>Forward Deployed Engineering · Final Deployment Showcase</small>
          </span>
        </span>
        <span className="spacer" />
        <Link className="btn primary" href="/login">Sign in →</Link>
      </header>
      <main className="page">
        <section className="hero">
          <div className="kicker">Recommendation</div>
          <h1>Deploy one AI-ATS core to both pilots — Silico first for speed, Carbon Bank in the same release train for the renewal.</h1>
          <p>
            <strong>Situation:</strong> TalentFlow AI is at 8.4% beta adoption; uncached synchronous scoring costs $4.12/run, breaches the 450 ms P95 budget (2,380 ms) and drags standalone gross margin to 19.4%.{" "}
            <strong>Complication:</strong> $420K of pilot ACV and $1.8M of pipeline sit behind two CISO/CTO veto gates (exec-salary bleed, pod leakage) and two workflow dead-ends (HTTP 403 reviewers, offline .xlsm approvals).{" "}
            <strong>Resolution:</strong> an async, evidence-cited, guard-railed screening core shared at <strong>{platform.sharedPct}%</strong>, with each client&apos;s difference isolated in config and three port adapters.
          </p>
        </section>

        <div className="two">
          {(["silico", "carbon_bank"] as const).map((t) => {
            const cfg = TENANTS[t];
            const s = IMPACT_STATEMENTS[t];
            const r = sharedCoreReport(t);
            return (
              <div key={t} className="card">
                <div className="card-h" style={{ borderTop: `4px solid ${cfg.theme.colorPrimary}`, borderRadius: "8px 8px 0 0" }}>
                  <strong>{cfg.name}</strong>
                  <span className="chip info">{cfg.mode === "standalone" ? "Standalone land · $135K" : "Suite renewal · $285K"}</span>
                  <span className="spacer" />
                  <span className="chip ok">{r.sharedPct}% shared core</span>
                </div>
                <div className="card-b stack">
                  <div>{cfg.headline}</div>
                  <div className="eq">
                    <div><strong>Intervention →</strong> {s.intervention}</div>
                    <div style={{ marginTop: 6 }}><strong>Δ Leading →</strong> {s.leading}</div>
                    <div style={{ marginTop: 6 }}><strong>Δ Lagging →</strong> {s.lagging}</div>
                  </div>
                  <div className="metrics">
                    <div className="metric"><div className="k">{cfg.kpis.baselineLabel}</div><div className="v">{cfg.kpis.baselineValue} → {cfg.kpis.targetValue} {cfg.kpis.unit}</div></div>
                    <div className="metric"><div className="k">Gross margin ({m[t].ref})</div><div className="v"><span className="bad">{m[t].before}%</span> → <span className="good">{m[t].after}%</span></div></div>
                    <div className="metric"><div className="k">AI COGS saved / month</div><div className="v good">${m[t].monthlyAiSavingsUsd.toLocaleString()}</div></div>
                  </div>
                  <Link className="btn primary" href="/login">Sign in as {cfg.mode === "standalone" ? "Silico" : "Carbon Bank"} staff →</Link>
                </div>
              </div>
            );
          })}
        </div>

        <div className="card card-b" style={{ marginTop: 16 }}>
          <div className="kicker">What the demo proves in ~6 minutes</div>
          <ol style={{ margin: "8px 0 0", paddingLeft: 18, lineHeight: 1.7 }}>
            <li>40 CVs ranked with page-cited evidence in under a second; HTTP 202 ack, results stream — no 504s.</li>
            <li>Only the top-K hit the LLM; repeat runs are $0 cache hits → cost per eval far below the $0.08 target.</li>
            <li>Guardrails visibly fire: PII redaction, prompt-injection neutralised, hallucinated skill rejected, pod/exec-tier isolation.</li>
            <li>FDE Inspector: live JSON telemetry, per-tenant kill-switch, LLM-outage chaos toggle → deterministic fallback.</li>
            <li>Silico: seat-less guest link → client approves → signed Bench ERP webhook &lt; 500 ms. Carbon Bank: parallel Branch + Risk quorum → VN-PaySync with 48h lock.</li>
          </ol>
        </div>
      </main>
    </div>
  );
}
