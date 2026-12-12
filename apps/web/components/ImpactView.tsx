"use client";
import { useEffect, useState } from "react";
import { BASELINE, IMPACT_STATEMENTS } from "@pragmati/core/client";
import { TENANTS } from "@pragmati/tenants";
import { fmtMs, fmtUsd } from "@/lib/client";

interface Impact {
  tenantId: "silico" | "carbon_bank";
  runs: number;
  evaluated: number;
  costUsd: number;
  costPerEvalUsd: number | null;
  costPerRunUsd: number | null;
  llmCalls: number;
  cacheHits: number;
  cacheHitRate: number | null;
  screeningP95Ms: number | null;
  ackMaxMs: number | null;
  fallbacks: number;
  guardrails: Record<string, number>;
  guestViews: number;
  guest403s: number;
  approvals: number;
  handoffs: { status: string; latencyMs: number; target: string }[];
  decisions: number;
  overrideRate: number | null;
  margin: { before: number; after: number; ref: string };
  marginAtTarget: { before: number; after: number; monthlyAiSavingsUsd: number };
}

/** Live leading metrics computed from stored telemetry (refreshes every 5s). */
export function ImpactView() {
  const [data, setData] = useState<Impact[] | null>(null);
  useEffect(() => {
    const load = () => fetch("/api/impact", { cache: "no-store" }).then((r) => r.json()).then((j) => setData(j.tenants)).catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);
  if (!data) return <div className="page"><div className="card empty">Loading impact…</div></div>;

  return (
    <main className="page stack">
      <div>
        <div className="kicker">Mathematical Impact Statement — live</div>
        <h1 style={{ marginTop: 4 }}>Technical intervention → Δ leading metric → Δ lagging KPI</h1>
        <p className="muted">Leading metrics below are computed at read time from the telemetry events you just generated in the Workbench. Lagging KPIs are modeled from data-room baselines and validated during the pilot.</p>
      </div>
      <div className="two">
        {data.map((d) => {
          const cfg = TENANTS[d.tenantId];
          const s = IMPACT_STATEMENTS[d.tenantId];
          const webhook = d.handoffs.filter((h) => h.target === "bench_erp");
          const maxWebhook = webhook.length ? Math.max(...webhook.map((h) => h.latencyMs)) : null;
          return (
            <div key={d.tenantId} className="card">
              <div className="card-h" style={{ borderTop: `4px solid ${cfg.theme.colorPrimary}`, borderRadius: "8px 8px 0 0" }}>
                <strong>{cfg.name}</strong>
                <span className="spacer" />
                <span className="chip">{d.runs} screening runs · {d.evaluated} CVs</span>
              </div>
              <div className="card-b stack">
                <div className="eq">
                  <div><strong>Intervention:</strong> {s.intervention}</div>
                  <div style={{ marginTop: 6 }}><strong>Δ Leading:</strong> {s.leading}</div>
                  <div style={{ marginTop: 6 }}><strong>Δ Lagging:</strong> {s.lagging}</div>
                </div>
                <div className="metrics">
                  <M k="Cost per run (measured)" v={fmtUsd(d.costPerRunUsd, 4)} d={`baseline $${BASELINE.costPerRunUsd}/run`} good={d.costPerRunUsd !== null} />
                  <M k="Cost per eval (measured)" v={fmtUsd(d.costPerEvalUsd, 5)} d="target ≤ $0.08" good={d.costPerEvalUsd !== null} />
                  <M k="Cache hit rate" v={d.cacheHitRate === null ? "—" : `${d.cacheHitRate}%`} d={`${d.cacheHits} hits / ${d.llmCalls} LLM calls`} />
                  <M k="API ack (max)" v={fmtMs(d.ackMaxMs)} d="budget < 250 ms" good={d.ackMaxMs !== null && d.ackMaxMs < 250} />
                  <M k="Batch scoring P95" v={fmtMs(d.screeningP95Ms)} d={`baseline P95 ${BASELINE.p95Ms} ms per call`} />
                  <M k="Fallbacks (zero 504s)" v={String(d.fallbacks)} d="deterministic degradation" />
                  <M k="Guest views / HTTP 403" v={`${d.guestViews} / ${d.guest403s}`} d="target: 0% 403" good={d.guest403s === 0} />
                  <M k="HITL decisions" v={String(d.decisions)} d={d.overrideRate === null ? "override rate —" : `override rate ${d.overrideRate}%`} />
                  <M k="Approval votes" v={String(d.approvals)} d={d.tenantId === "carbon_bank" ? "parallel Branch + Risk quorum" : "client guest sign-off"} />
                  {d.tenantId === "silico" && <M k="ERP webhook latency (max)" v={fmtMs(maxWebhook)} d="SLA < 500 ms" good={maxWebhook !== null && maxWebhook < 500} />}
                  <M k={`Gross margin (${d.margin.ref})`} v={`${d.margin.before}% → ${d.margin.after}%`} d={`at measured $/run; floor 65%`} good={d.margin.after >= 65} />
                  <M k="AI COGS saved / month" v={`$${d.marginAtTarget.monthlyAiSavingsUsd.toLocaleString()}`} d="at $0.08/run target" good />
                </div>
                <div>
                  <div className="kicker">Guardrail interventions</div>
                  <div className="row small" style={{ marginTop: 6 }}>
                    {Object.keys(d.guardrails).length === 0 && <span className="muted">None yet — run a screening.</span>}
                    {Object.entries(d.guardrails).map(([k, v]) => (
                      <span key={k} className="chip lock">{k} · {v}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}

function M({ k, v, d, good }: { k: string; v: string; d?: string; good?: boolean }) {
  return (
    <div className="metric">
      <div className="k">{k}</div>
      <div className={`v ${good ? "good" : ""}`}>{v}</div>
      {d && <div className="d muted">{d}</div>}
    </div>
  );
}
