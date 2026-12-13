import Link from "next/link";
import { notFound } from "next/navigation";
import { ACTIVE_STAGES, allowedTransitions, can, canSeeCandidate, canSeeRequisition, maskNationalId, type Stage } from "@pragmati/core";
import { updateRequisitionAction, importAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { OfferForm, ShareForm, StageMover } from "@/components/pipeline";
import { ScreeningPanel } from "@/components/ScreeningPanel";
import { ActionForm, CopyBox, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { adaptersFor, repo } from "@/lib/server";
import { approvalState, podLock } from "@/lib/workflow";
import { CollisionBanner, IngestBadge, PodLockBadge, QualityStrip, SupplyTag } from "@/components/signals";
import { daysSince, fmtDateTime, podLabel, STAGE_TONE, stageLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function RequisitionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireTenantUser("requisition.view");
  const { cfg, actor } = user;
  const { id } = await params;
  const sp = await searchParams;
  const tab = sp.tab ?? "pipeline";
  const r = await repo();
  const req = await r.getRequisition(cfg.tenantId, id);
  if (!req || !canSeeRequisition(actor, req)) notFound();
  const adapters = adaptersFor(cfg);
  const apps = await r.listApplicationsByRequisition(cfg.tenantId, id);
  const cands = await r.getCandidates(cfg.tenantId, apps.map((a) => a.candidateId));
  const visible = new Map(cands.filter((c) => canSeeCandidate(actor, c)).map((c) => [c.candidateId, c]));
  const rows = apps.filter((a) => visible.has(a.candidateId));
  const hidden = apps.length - rows.length;
  const offers = await r.listOffers(cfg.tenantId, { requisitionId: id });
  const approvals = new Map(await Promise.all(rows.filter((a) => a.stage === "in_review" || a.stage === "offer").map(async (a) => [a.applicationId, await approvalState(r, cfg, req, a)] as const)));
  const canMove = can(user.role, "pipeline.move");
  const flags = await r.getFlags(cfg.tenantId);
  const pos = adapters.hcm.describePosition(req);
  const locks = new Map(await Promise.all(rows.map(async (a) => [a.applicationId, await podLock(r, cfg, a.candidateId, a.podId ?? null, visible.get(a.candidateId)?.availability)] as const)));
  const salaryCfg = cfg.features.salaryApprovalFreeze ? { budget: req.budgetMonthlyVnd ?? null, capPct: cfg.features.budgetCapPct } : null;

  const tabs = [
    ["pipeline", "Pipeline"],
    ["screening", "AI screening"],
    ["details", "Details & sourcing"],
    ["activity", "Activity"],
  ];

  return (
    <AppShell
      user={user}
      active="/requisitions"
      title={req.title}
      actions={<span className={`chip ${req.status === "open" ? "ok" : ""}`}>{req.status.replace("_", " ")}</span>}
    >
      <div className="row small">
        <span className="chip">{req.code}</span>
        <span className="chip">📍 {req.location}</span>
        <span className="chip">≥ {req.minYears} yrs</span>
        <span className="chip">{req.openings} opening(s)</span>
        {pos && <span className="chip info">PeopleCore: {pos.label} · {pos.costCenter}</span>}
        {req.budgetMonthlyVnd && cfg.ui.showCoreHcmChrome && <span className="chip num">Budget {req.budgetMonthlyVnd.toLocaleString("vi-VN")} ₫/mo</span>}
        {req.podId && <span className="chip info">Pod: {podLabel(cfg, req.podId)}</span>}
        {req.source === "erp_api" && <span className="chip">Created by Bench ERP API</span>}
        {req.confidentialityTier === "exec_band_L9" && <span className="chip bad">Confidential · exec_band_L9</span>}
        {req.skills.map((s) => <span key={s.skill} className="chip" title={`weight ${s.weight}`}>{s.skill} {"●".repeat(s.weight)}</span>)}
      </div>
      <nav className="tabsbar">
        {tabs.map(([k, l]) => <Link key={k} href={`/requisitions/${id}?tab=${k}`} className={tab === k ? "on" : ""}>{l}</Link>)}
      </nav>
      {hidden > 0 && <div className="small muted">🔒 {hidden} candidate(s) in this pipeline are hidden from you by pod or confidentiality policy.</div>}

      {tab === "pipeline" && (
        <>
          {sp.shared && (
            <div className="card card-b" data-share-link>
              <strong>Review link created</strong> — candidates moved to {stageLabel(cfg, "in_review")}. Send this link to the {cfg.policy.guestAudience === "client_hiring_manager" ? "client hiring manager" : "risk reviewer"}; it expires {fmtDateTime(sp.until)}.
              <CopyBox value={sp.shared} />
            </div>
          )}
          {flags.simulate_payroll_lock && <div className="flash warn">{cfg.terminology.heldMessage}</div>}
          <div className="kanban">
            {ACTIVE_STAGES.concat(["hired"]).map((stage) => {
              const col = rows.filter((a) => a.stage === stage).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
              return (
                <section key={stage} className="col" data-stage={stage}>
                  <div className="col-h">{stageLabel(cfg, stage)} <span className="chip">{col.length}</span></div>
                  <div className="col-b">
                    {stage === "shortlisted" && canMove && can(user.role, "shortlist.share") && flags.guest_review_enabled && (
                      <ShareForm requisitionId={id} audience={cfg.policy.guestAudience} ttlHours={cfg.policy.guestLinkTtlHours} candidates={col.map((a) => ({ applicationId: a.applicationId, name: visible.get(a.candidateId)!.fullName }))} />
                    )}
                    {col.map((a) => {
                      const c = visible.get(a.candidateId)!;
                      const ap = approvals.get(a.applicationId);
                      const offer = offers.find((o) => o.applicationId === a.applicationId && o.status !== "cancelled");
                      const options = allowedTransitions(a.stage as Stage)
                        .filter((t) => t !== "hired" && (t !== "offer" || ap?.authorized))
                        .map((t) => ({ value: t, label: t === "in_review" ? `Send to ${stageLabel(cfg, "in_review")}` : stageLabel(cfg, t) }));
                      return (
                        <div key={a.applicationId} className="kcard" data-application={a.applicationId}>
                          <div className="row" style={{ justifyContent: "space-between" }}>
                            <Link className="nm" href={`/candidates/${c.candidateId}`}>{c.fullName}</Link>
                            {a.band && <span className={`band ${a.band}`} title="AI confidence band">{a.band} · {a.score?.toFixed(2)}</span>}
                          </div>
                          <div className="small muted">{c.headline} · {c.yearsExperience} yrs</div>
                          <div className="row small" style={{ marginTop: 4 }}>
                            <SupplyTag c={c} />
                            <QualityStrip c={c} />
                            <PodLockBadge lock={locks.get(a.applicationId) ?? null} />
                            {c.extraction && c.extraction.status !== "full" && <IngestBadge c={c} />}
                          </div>
                          <CollisionBanner lock={locks.get(a.applicationId) ?? null} />
                          <div className="row small" style={{ marginTop: 4 }}>
                            {a.aiTag === "priority" && <span className="chip ok">AI priority</span>}
                            {c.consent?.status !== "verified" && <span className="chip warn" title="Imported from a job board; consent not verified">Consent ?</span>}
                            <span className="chip">{daysSince(a.updatedAt)}d in stage</span>
                          </div>
                          {a.proposedSalary && cfg.features.salaryApprovalFreeze && (a.stage === "in_review" || a.stage === "offer") && (
                            <div className="small num" style={{ marginTop: 4 }}>Salary {a.approvedSalary ? `approved ${a.approvedSalary.toLocaleString("vi-VN")} ₫` : `proposed ${a.proposedSalary.toLocaleString("vi-VN")} ₫ (awaiting matrix)`}</div>
                          )}
                          {ap && (
                            <div className="small" style={{ marginTop: 6 }}>
                              {ap.nodes.map((n) => {
                                const v = ap.votes.find((x) => x.node === n.node);
                                return <div key={n.node}>{v ? (v.decision === "approved" ? "✔" : "✖") : "⏳"} {n.label}{!v && n.approverRole === "external_guest" ? " (via review link)" : ""}</div>;
                              })}
                            </div>
                          )}
                          {offer && (
                            <div className="small" style={{ marginTop: 6 }}>
                              Offer <span className={`chip ${offer.status === "delivered" ? "ok" : offer.status === "held" ? "warn" : "bad"}`}>{offer.status}{offer.heldReason === "erp_maintenance" ? " · ERP lock" : ""}</span> start {offer.startDate}
                              {offer.salary && cfg.ui.showCoreHcmChrome ? <span className="muted num"> · {offer.salary.toLocaleString("vi-VN")} ₫</span> : null}
                              {offer.nationalId && <span className="muted"> · ID {maskNationalId(offer.nationalId)}</span>}
                              {offer.status === "rejected" && <div className="flash bad">{offer.errors.map((e) => e.split(": ").slice(1).join(": ")).join(" ")}</div>}
                            </div>
                          )}
                          {canMove && stage === "offer" && can(user.role, "offer.manage") && (!offer || offer.status === "rejected") && (
                            <OfferForm applicationId={a.applicationId} requisitionId={id} requiresNationalId={cfg.hiring.requiresNationalId} requiresBranch={cfg.hiring.requiresBranchCode} branches={adapters.hcm.listBranches()} defaultBranch={req.branchCode} cta={cfg.terminology.handoffCta} salary={salaryCfg ? { ...salaryCfg, approved: a.approvedSalary ?? null } : null} />
                          )}
                          {canMove && stage !== "hired" && <StageMover applicationId={a.applicationId} requisitionId={id} options={options} band={a.band ?? null} codilityFailed={c.quality?.codility ? !c.quality.codility.pass : false} salary={salaryCfg} />}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
          <details className="card card-b">
            <summary><strong>{stageLabel(cfg, "rejected")} / {stageLabel(cfg, "withdrawn")} ({rows.filter((a) => a.stage === "rejected" || a.stage === "withdrawn").length})</strong></summary>
            {rows
              .filter((a) => a.stage === "rejected" || a.stage === "withdrawn")
              .map((a) => {
                const last = a.history.at(-1);
                return (
                  <div key={a.applicationId} className="row small" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--border)", padding: "6px 0" }}>
                    <Link href={`/candidates/${a.candidateId}`}>{visible.get(a.candidateId)!.fullName}</Link>
                    <span className={`chip ${STAGE_TONE[a.stage]}`}>{stageLabel(cfg, a.stage)}</span>
                    <span className="muted">{last?.reasonCode ?? ""} {last?.note ? `— ${last.note}` : ""}</span>
                    {canMove && <StageMover applicationId={a.applicationId} requisitionId={id} options={[{ value: "screening", label: "Re-open (back to screening)" }]} />}
                  </div>
                );
              })}
          </details>
        </>
      )}

      {tab === "screening" && (
        <ScreeningPanel
          requisitionId={id}
          canRun={can(user.role, "screening.run") && req.status === "open"}
          candidateCount={rows.filter((a) => ACTIVE_STAGES.includes(a.stage as Stage)).length}
          topK={flags.llm_rerank_top_k}
          aiEnabled={flags.ai_screening_enabled}
          costTarget={cfg.costPerEvalTargetUsd}
          tenant={cfg.tenantId}
          finops={cfg.ui.showRecruiterFinOps || user.role !== "recruiter" ? "full" : "quiet"}
        />
      )}

      {tab === "details" && (
        <div className="two">
          <div className="card card-b">
            <h3>Edit requisition</h3>
            {can(user.role, "requisition.manage") ? (
              <ActionForm action={updateRequisitionAction} className="stack">
                <input type="hidden" name="requisitionId" value={id} />
                <div className="form-grid">
                  <label className="field full"><span>Title</span><input name="title" defaultValue={req.title} /></label>
                  <label className="field"><span>Location</span><input name="location" defaultValue={req.location} /></label>
                  <label className="field"><span>Minimum years</span><input name="minYears" type="number" min={0} defaultValue={req.minYears} /></label>
                  <label className="field"><span>Openings</span><input name="openings" type="number" min={1} defaultValue={req.openings} /></label>
                  <label className="field">
                    <span>Status</span>
                    <select name="status" defaultValue={req.status}>
                      {["open", "on_hold", "filled", "closed"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                    </select>
                  </label>
                  <label className="field full"><span>Skills</span><textarea name="skills" defaultValue={req.skills.map((s) => `${s.skill}:${s.weight}${s.aliases?.length ? ` (${s.aliases.join("|")})` : ""}`).join(", ")} /></label>
                  <label className="field full"><span>Job description</span><textarea name="jdText" defaultValue={req.jdText} /></label>
                </div>
                <div className="row"><Submit>Save changes</Submit></div>
              </ActionForm>
            ) : (
              <p className="muted">Read-only for your role.</p>
            )}
          </div>
          <div className="stack">
            <div className="card card-b stack">
              <h3>Add candidates</h3>
              <Link className="btn" href={`/candidates?addTo=${id}`}>Search the talent pool →</Link>
              <Link className="btn" href={`/candidates/new?requisitionId=${id}`}>Add a new candidate (upload CV) →</Link>
            </div>
            {can(user.role, "candidate.import") && (
              <div className="card card-b">
                <h3>Import a job-board export into this requisition</h3>
                <p className="small muted">ITviec JSON, TopDev CSV, LinkedIn CSV or a generic CSV. Duplicates are merged on email/phone; incomplete rows go to review.</p>
                <ActionForm action={importAction} className="stack">
                  <input type="hidden" name="requisitionId" value={id} />
                  <input className="input" type="file" name="file" accept=".csv,.json,.txt" required />
                  <Submit>Import</Submit>
                </ActionForm>
              </div>
            )}
            <div className="card card-b">
              <h3>Job description</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{req.jdText || <span className="muted">—</span>}</p>
            </div>
          </div>
        </div>
      )}

      {tab === "activity" && (
        <div className="card">
          <table className="t">
            <thead><tr><th>When</th><th>Candidate</th><th>Change</th><th>By</th><th>Reason / note</th></tr></thead>
            <tbody>
              {rows
                .flatMap((a) => a.history.map((h) => ({ ...h, cand: visible.get(a.candidateId)!.fullName, cid: a.candidateId })))
                .sort((x, y) => (x.at < y.at ? 1 : -1))
                .slice(0, 200)
                .map((h, i) => (
                  <tr key={i}>
                    <td className="small">{fmtDateTime(h.at)}</td>
                    <td><Link href={`/candidates/${h.cid}`}>{h.cand}</Link></td>
                    <td className="small">{h.from ? stageLabel(cfg, h.from) : "—"} → <strong>{stageLabel(cfg, h.to)}</strong></td>
                    <td className="small mono">{h.by}</td>
                    <td className="small">{h.reasonCode ?? ""} {h.note ?? ""}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
