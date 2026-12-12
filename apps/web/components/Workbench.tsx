"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApprovalVote, ConfidenceBand, HandoffRecord, Requisition, TelemetryEvent } from "@pragmati/core/client";
import { BASELINE } from "@pragmati/core/client";
import { TENANTS } from "@pragmati/tenants";
import { api, fmtMs, fmtUsd, streamNdjson } from "@/lib/client";
import { EvidenceCard, type CandidateViewC, type EvalView } from "./EvidenceCard";
import { useDemo } from "./Shell";

type ReqRow = Requisition & { candidateCount: number; screened: number; shortlisted: number; hcmPosition: { label: string; costCenter?: string } | null };
interface ApprovalNode { node: string; label: string; approverRole: string; slaHours: number }
interface ApprovalState { candidateId: string; votes: ApprovalVote[]; authorized: boolean; pending: string[]; rejectedBy?: string }
interface Detail {
  requisition: ReqRow;
  candidates: CandidateViewC[];
  hiddenByPolicy: number;
  evaluations: EvalView[];
  approvalNodes: ApprovalNode[];
  approvals: ApprovalState[];
  handoffs: HandoffRecord[];
}
interface Summary {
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

export function Workbench() {
  const d = useDemo();
  const { ctx, cfg } = d;
  const [reqs, setReqs] = useState<ReqRow[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; ackMs?: number; topK?: number; excluded?: number } | null>(null);
  const [live, setLive] = useState<EvalView[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [tab, setTab] = useState<"all" | ConfidenceBand>("all");
  const [share, setShare] = useState<{ url: string; expiresAt: string } | null>(null);
  const [justification, setJustification] = useState("");
  const flashIds = useRef(new Set<string>());
  const flags = d.flags[ctx.tenant]?.flags;
  const isAdminView = ["recruiter", "hr_exec"].includes(cfg.personas.find((p) => p.actorId === ctx.persona)?.role ?? "");

  const loadReqs = useCallback(async () => {
    setErr(null);
    try {
      const r = await api<{ requisitions: ReqRow[] }>(ctx, "/api/requisitions");
      setReqs(r.requisitions);
      setSel((cur) => (cur && r.requisitions.some((x) => x.requisitionId === cur) ? cur : r.requisitions[0]?.requisitionId ?? null));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [ctx]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const r = await api<Detail>(ctx, `/api/requisitions/${id}`);
      setDetail(r);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [ctx]);

  useEffect(() => {
    setDetail(null);
    setSummary(null);
    setLive([]);
    setShare(null);
    loadReqs();
  }, [loadReqs]);

  useEffect(() => {
    if (!sel) return;
    setSummary(null);
    setLive([]);
    setShare(null);
    setProgress(null);
    loadDetail(sel);
    api(ctx, "/api/telemetry", { method: "POST", body: JSON.stringify({ name: "requisition_opened", properties: { requisition_id: sel } }) })
      .then((r) => d.pushEvents([(r as { event: TelemetryEvent }).event]))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, loadDetail]);

  async function runScreening() {
    if (!detail) return;
    setRunning(true);
    setLive([]);
    setSummary(null);
    setTab("all");
    flashIds.current.clear();
    setProgress({ done: 0, total: detail.candidates.length });
    try {
      await streamNdjson(ctx, "/api/screenings", { requisitionId: detail.requisition.requisitionId }, (line) => {
        if (line.type === "ack") {
          setProgress((p) => ({ ...(p ?? { done: 0, total: 0 }), ackMs: line.ackMs as number }));
        } else if (line.type === "queued") {
          d.pushEvents([line.event as TelemetryEvent]);
        } else if (line.type === "prepared") {
          setProgress((p) => ({ ...(p ?? { done: 0 }), total: line.total as number, topK: line.topK as number, excluded: line.excludedByRbac as number, done: 0 }));
        } else if (line.type === "evaluation") {
          const ev = line.evaluation as EvalView;
          flashIds.current.add(ev.candidateId);
          setLive((prev) => [...prev, ev]);
          setProgress((p) => ({ ...(p ?? { total: 0 }), ...(line.progress as { done: number; total: number }) }));
        } else if (line.type === "summary") {
          setSummary(line.summary as Summary);
          d.pushEvents(line.events as TelemetryEvent[]);
        } else if (line.type === "error") {
          d.toast(`Screening error: ${line.message}`);
        }
      });
      await loadDetail(detail.requisition.requisitionId);
      loadReqs();
      d.refreshFlags().catch(() => {});
    } catch (e) {
      d.toast((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  async function decide(e: EvalView, status: "shortlisted" | "hold" | "rejected", reason?: string) {
    try {
      const r = await api<{ event: TelemetryEvent }>(ctx, `/api/evaluations/${e.evaluationId}/decision`, { method: "POST", body: JSON.stringify({ status, reason, band: e.band }) });
      d.pushEvents([r.event]);
      d.toast(`${e.candidate.displayName}: ${status}`);
      await loadDetail(e.requisitionId);
      loadReqs();
    } catch (x) {
      d.toast((x as Error).message);
    }
  }

  async function createShare() {
    if (!detail) return;
    const ids = detail.evaluations.filter((e) => e.decision?.status === "shortlisted").map((e) => e.candidateId);
    try {
      const r = await api<{ url: string; expiresAt: string; event: TelemetryEvent }>(ctx, "/api/shortlists/share", { method: "POST", body: JSON.stringify({ requisitionId: detail.requisition.requisitionId, candidateIds: ids }) });
      setShare(r);
      d.pushEvents([r.event]);
      await navigator.clipboard?.writeText(r.url).catch(() => {});
      d.toast("Guest review link created (copied). Open it in a private window — no login, no HTTP 403.");
    } catch (x) {
      d.toast((x as Error).message);
    }
  }

  async function vote(candidateId: string, node: ApprovalNode, decision: "approved" | "rejected") {
    if (!detail) return;
    const persona = cfg.personas.find((p) => p.role === node.approverRole);
    try {
      const r = await api<{ event: TelemetryEvent }>(ctx, "/api/approvals", {
        method: "POST",
        body: JSON.stringify({ requisitionId: detail.requisition.requisitionId, candidateId, node: node.node, decision, asPersona: persona?.actorId, justification: justification || undefined }),
      });
      d.pushEvents([r.event]);
      await loadDetail(detail.requisition.requisitionId);
    } catch (x) {
      d.toast((x as Error).message);
    }
  }

  async function handoff(candidateId: string) {
    if (!detail) return;
    try {
      const r = await api<{ handoff: HandoffRecord; event: TelemetryEvent }>(ctx, "/api/handoff", { method: "POST", body: JSON.stringify({ requisitionId: detail.requisition.requisitionId, candidateId }) });
      d.pushEvents([r.event]);
      d.toast(r.handoff.detail);
      await loadDetail(detail.requisition.requisitionId);
    } catch (x) {
      d.toast((x as Error).message);
    }
  }

  // Show streamed rows while running, persisted rows otherwise.
  const rows: EvalView[] = useMemo(() => {
    const src = running || (live.length && !detail?.evaluations.length) ? live : detail?.evaluations ?? [];
    return [...src].sort((a, b) => b.score - a.score);
  }, [running, live, detail]);
  const bandCounts = useMemo(() => rows.reduce<Record<string, number>>((a, e) => ((a[e.band] = (a[e.band] ?? 0) + 1), a), {}), [rows]);
  const visible = rows.filter((e) => tab === "all" || e.band === tab);
  const shortlisted = (detail?.evaluations ?? []).filter((e) => e.decision?.status === "shortlisted");
  const topK = flags?.llm_rerank_top_k ?? cfg.defaultFlags.llm_rerank_top_k;
  const estCost = Math.min(topK, detail?.candidates.length ?? 0) * 0.0009;

  if (err) return <div className="page"><div className="card card-b">⚠ {err}</div></div>;

  return (
    <div className="page">
      <div className="grid-wb">
        {/* ---------------- Requisitions ---------------- */}
        <section className="card" aria-label="Requisitions">
          <div className="card-h">
            <strong>{cfg.terminology.requisition}</strong>
            <span className="spacer" />
            <span className="chip">{reqs.length}</span>
          </div>
          {reqs.map((r) => (
            <button key={r.requisitionId} className={`req ${sel === r.requisitionId ? "on" : ""}`} onClick={() => setSel(r.requisitionId)}>
              <div className="t">{r.title}</div>
              {r.titleLocal && <div className="l">{r.titleLocal}</div>}
              <div className="row small" style={{ marginTop: 6, gap: 5 }}>
                <span className="chip">{r.code}</span>
                {r.podId && <span className="chip info">pod: {cfg.pods?.find((p) => p.podId === r.podId)?.label ?? r.podId}</span>}
                {r.hcmPosition?.costCenter && <span className="chip info">{r.hcmPosition.costCenter}</span>}
                {r.confidentialityTier === "exec_band_L9" && <span className="chip bad">exec_band_L9</span>}
              </div>
              <div className="l">
                {r.candidateCount} CVs · {r.screened} screened · {r.shortlisted} shortlisted
              </div>
            </button>
          ))}
          <div className="card-b small muted">
            {cfg.tenantId === "carbon_bank" ? "Tip: switch persona to Thao Vu (HR exec) to reveal the exec_band_L9 requisition." : "Tip: switch to the EU InsurTech pod — US Core requisitions and EU-exclusive CVs swap visibility."}
          </div>
        </section>

        {/* ---------------- Main ---------------- */}
        <section className="stack">
          {!detail && <div className="card empty">Loading…</div>}
          {detail && (
            <>
              <div className="card card-b">
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <div style={{ flex: 1, minWidth: 260 }}>
                    <div className="kicker">{detail.requisition.code} · {detail.requisition.source === "erp_api" ? "Created via Bench ERP API (zero-touch)" : "Created in Workbench (PeopleCore-linked)"}</div>
                    <h2 style={{ marginTop: 4 }}>{detail.requisition.title}</h2>
                    {detail.requisition.titleLocal && <div className="muted">{detail.requisition.titleLocal}</div>}
                    <div className="row small" style={{ marginTop: 8 }}>
                      <span className="chip">📍 {detail.requisition.location}</span>
                      <span className="chip">≥ {detail.requisition.minYears} yrs</span>
                      {detail.requisition.hcmPosition && <span className="chip info">PeopleCore: {detail.requisition.hcmPosition.label}</span>}
                      {detail.requisition.podId && <span className="chip info">client_pod_id: {detail.requisition.podId}</span>}
                    </div>
                    <div className="row small" style={{ marginTop: 8 }}>
                      {detail.requisition.skills.map((s) => (
                        <span key={s.skill} className="chip" title={`weight ${s.weight}`}>{s.skill} {"●".repeat(s.weight)}</span>
                      ))}
                    </div>
                  </div>
                  <div className="stack" style={{ minWidth: 280, alignItems: "flex-end" }}>
                    <button className="btn primary lg" onClick={runScreening} disabled={running || detail.candidates.length === 0}>
                      {running ? "Screening…" : `▶ Run AI screening on ${detail.candidates.length} CVs`}
                    </button>
                    <div className="row small" title="FinOps-CostGuardPill">
                      <span className="chip ok">Est. LLM spend ≈ {fmtUsd(estCost, 3)} (top-{topK} only)</span>
                      <span className="chip">baseline ${BASELINE.costPerRunUsd.toFixed(2)}/run</span>
                    </div>
                    {detail.hiddenByPolicy > 0 && <span className="chip lock small">🔒 {detail.hiddenByPolicy} CV(s) hidden by tier/pod policy before retrieval</span>}
                  </div>
                </div>
              </div>

              {(progress || summary) && (
                <div className="card card-b" aria-live="polite">
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>ATS-AsyncBatchDrawer</strong>
                    <span className="small muted">
                      {progress?.ackMs !== undefined && <>HTTP 202 ack in <strong>{fmtMs(progress.ackMs)}</strong> · </>}
                      {running ? `Batch queued (${progress?.done ?? 0}/${progress?.total ?? 0} CVs scored). Results stream incrementally; safe to navigate away.` : summary ? "Batch complete." : ""}
                    </span>
                  </div>
                  <div className="progress" style={{ margin: "10px 0" }}>
                    <div style={{ width: `${progress && progress.total ? (progress.done / progress.total) * 100 : summary ? 100 : 0}%` }} />
                  </div>
                  {summary && (
                    <div className="metrics">
                      <Metric k="CVs evaluated" v={String(summary.evaluated)} d={summary.excludedByRbac ? `${summary.excludedByRbac} excluded by pod/tier policy` : "full multi-page parse"} />
                      <Metric k="LLM calls (top-K)" v={String(summary.llmCalls)} d={`${summary.evaluated - summary.llmCalls - summary.cacheHits} scored at $0 by Tier-1`} />
                      <Metric k="Cache hits ($0)" v={String(summary.cacheHits)} d="content-hash reuse" good={summary.cacheHits > 0} />
                      <Metric k="Fallbacks" v={String(summary.fallbacks)} d={`circuit ${summary.circuit}${summary.aiEnabled ? "" : " · AI off"}`} bad={summary.fallbacks > 0} />
                      <Metric k="Cost per eval" v={fmtUsd(summary.costPerEvalUsd, 5)} d={`target ≤ $${cfg.costPerEvalTargetUsd.toFixed(2)}`} good />
                      <Metric k="Batch cost" v={fmtUsd(summary.costUsd, 4)} d={`vs $${BASELINE.costPerRunUsd.toFixed(2)}/run baseline`} good />
                      <Metric k="Time to ranked list" v={fmtMs(summary.durationMs)} d={cfg.tenantId === "silico" ? "baseline: 5 days to shortlist" : "baseline: 46-day Time-to-Offer"} good />
                    </div>
                  )}
                </div>
              )}

              <div className="card">
                <div className="card-h">
                  <strong>Ranked candidates</strong>
                  <span className="small muted">— Band A auto-tagged only; humans decide everything else</span>
                  <span className="spacer" />
                  <div className="tabs">
                    {(["all", "A", "B", "C", "D"] as const).map((b) => (
                      <button key={b} className={`tab ${tab === b ? "on" : ""}`} onClick={() => setTab(b)}>
                        {b === "all" ? `All ${rows.length}` : `${b} · ${bandCounts[b] ?? 0}`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="card-b">
                  {rows.length === 0 && <div className="empty">Not screened yet. Press <strong>Run AI screening</strong> — results stream in as each CV is scored.</div>}
                  {visible.slice(0, 60).map((e) => (
                    <EvidenceCard
                      key={e.evaluationId}
                      e={e}
                      flash={running && flashIds.current.has(e.candidateId)}
                      canDecide={!running && isAdminView}
                      onDecide={(s, r) => decide(e, s, r)}
                      onExpand={() => api(ctx, "/api/telemetry", { method: "POST", body: JSON.stringify({ name: "evidence_expanded", properties: { candidate_id: e.candidateId, band: e.band } }) }).then((r) => d.pushEvents([(r as { event: TelemetryEvent }).event])).catch(() => {})}
                    />
                  ))}
                  {visible.length > 60 && <p className="muted small">Showing 60 of {visible.length} (virtualised in production — VDI budget).</p>}
                </div>
              </div>

              {/* ---------------- Next step: tenant adapter surfaces ---------------- */}
              <div className="card">
                <div className="card-h">
                  <strong>{cfg.terminology.approvalTitle}</strong>
                  <span className="spacer" />
                  <span className="chip">{shortlisted.length} shortlisted</span>
                </div>
                <div className="card-b stack">
                  {shortlisted.length === 0 && <div className="muted">Confirm at least one candidate (HITL gate 1) to unlock {cfg.mode === "standalone" ? "client sharing" : "matrix approval"}.</div>}

                  {cfg.adapters.approval === "guest_client" && shortlisted.length > 0 && (
                    <div className="stack">
                      <div className="row">
                        <button className="btn primary" onClick={createShare} disabled={!flags?.guest_review_enabled}>🔗 Share anonymised shortlist with client</button>
                        <span className="small muted">Seat-less · {cfg.policy.guestLinkTtlHours}h expiry · pod-scoped · names & compensation masked</span>
                      </div>
                      {share && (
                        <div className="eq">
                          <div className="row" style={{ justifyContent: "space-between" }}>
                            <span>Expires {new Date(share.expiresAt).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })} ICT</span>
                            <a className="btn sm" href={share.url} target="_blank" rel="noreferrer">Open as client ↗</a>
                          </div>
                          <div style={{ wordBreak: "break-all", marginTop: 6 }}>{share.url}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {shortlisted.map((e) => {
                    const a = detail.approvals.find((x) => x.candidateId === e.candidateId);
                    const ho = detail.handoffs.find((h) => h.candidateId === e.candidateId);
                    return (
                      <div key={e.candidateId} className="node" style={{ padding: 12 }}>
                        <div className="row" style={{ justifyContent: "space-between" }}>
                          <strong>{e.candidate.displayName}</strong>
                          <span className={`band ${e.band}`}>Band {e.band} · {e.score.toFixed(2)}</span>
                        </div>
                        <div className="dag" style={{ marginTop: 10 }}>
                          <div className="node ok">✔ Recruiter shortlist<br /><span className="small muted">HITL gate 1</span></div>
                          <div className="stack" style={{ gap: 6 }}>
                            {detail.approvalNodes.map((n) => {
                              const v = [...(a?.votes ?? [])].reverse().find((x) => x.node === n.node);
                              const st = v?.decision === "approved" ? "ok" : v?.decision === "rejected" ? "no" : "wait";
                              return (
                                <div key={n.node} className={`node ${st}`}>
                                  <div className="row" style={{ justifyContent: "space-between" }}>
                                    <span>{st === "ok" ? "✔" : st === "no" ? "✖" : "⏳"} {n.label}</span>
                                    <span className="small muted">SLA {n.slaHours}h</span>
                                  </div>
                                  {v && <div className="small mono muted">hash {v.decisionHash.slice(0, 12)}…</div>}
                                  {!v && n.approverRole !== "external_guest" && (
                                    <div className="row" style={{ marginTop: 6 }}>
                                      <button className="btn sm" onClick={() => vote(e.candidateId, n, "approved")}>Approve as {n.label}</button>
                                      <button className="btn sm danger" onClick={() => vote(e.candidateId, n, "rejected")}>Reject</button>
                                    </div>
                                  )}
                                  {!v && n.approverRole === "external_guest" && <div className="small muted">Waiting for client via guest link</div>}
                                </div>
                              );
                            })}
                          </div>
                          <div className={`node ${ho?.status === "delivered" ? "ok" : ho?.status === "failed" ? "no" : "wait"}`}>
                            <div>{cfg.integration.target}</div>
                            {ho ? (
                              <div className="small">
                                <strong>{ho.status}</strong> · {fmtMs(ho.latencyMs)}
                                <div className="muted">{ho.detail}</div>
                              </div>
                            ) : a?.authorized && cfg.adapters.handoff === "vn_paysync" ? (
                              <button className="btn sm primary" style={{ marginTop: 6 }} onClick={() => handoff(e.candidateId)}>{cfg.terminology.handoffCta}</button>
                            ) : (
                              <div className="small muted">{a?.rejectedBy ? `Rejected by ${a.rejectedBy}` : cfg.adapters.handoff === "bench_erp_webhook" ? "Fires automatically on client approval (signed webhook, <500ms SLA)" : "Unlocks when both nodes approve"}</div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {cfg.adapters.approval === "matrix_quorum" && shortlisted.length > 0 && flags?.simulate_payroll_lock && (
                    <div>
                      <div className="kicker">Payroll-lock justification (required to approve during the 48h lock)</div>
                      <textarea className="reason" value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="e.g. Branch opening 02/01 — start date deferred to next payroll cycle, Risk Committee informed" />
                    </div>
                  )}
                  {cfg.adapters.approval === "guest_client" && shortlisted.length > 0 && (
                    <button className="btn sm" onClick={() => loadDetail(detail.requisition.requisitionId)}>↻ Refresh client decisions</button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Metric({ k, v, d, good, bad }: { k: string; v: string; d?: string; good?: boolean; bad?: boolean }) {
  return (
    <div className="metric">
      <div className="k">{k}</div>
      <div className={`v ${good ? "good" : ""} ${bad ? "bad" : ""}`}>{v}</div>
      {d && <div className="d muted">{d}</div>}
    </div>
  );
}

export const tenantName = (t: keyof typeof TENANTS) => TENANTS[t].name;
