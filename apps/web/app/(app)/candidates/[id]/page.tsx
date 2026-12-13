import Link from "next/link";
import { notFound } from "next/navigation";
import { can, canSeeCandidate, canSeeRequisition } from "@pragmati/core";
import { addNoteAction, addToRequisitionAction, setQualityAction } from "@/app/actions";
import { CollisionBanner, IngestBadge, PodLockBadge, QualityStrip, SupplyTag } from "@/components/signals";
import { podLock } from "@/lib/workflow";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDate, fmtDateTime, podLabel, STAGE_TONE, stageLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function CandidatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireTenantUser("candidate.view");
  const { cfg, actor } = user;
  const { id } = await params;
  const r = await repo();
  const c = await r.getCandidate(cfg.tenantId, id);
  if (!c || !canSeeCandidate(actor, c)) notFound();
  const apps = await r.listApplicationsByCandidate(cfg.tenantId, id);
  const reqs = await r.listRequisitions(actor);
  const reqById = new Map(reqs.map((q) => [q.requisitionId, q]));
  const myApps = apps.filter((a) => reqById.has(a.requisitionId));
  const otherPods = apps.filter((a) => !reqById.has(a.requisitionId) && ["sourced", "screening", "shortlisted", "in_review", "offer"].includes(a.stage)).length;
  const notes = await r.listNotes(cfg.tenantId, id, actor.podId);
  const openReqs = reqs.filter((q) => q.status === "open" && !apps.some((a) => a.requisitionId === q.requisitionId) && canSeeRequisition(actor, q));
  const showContacts = can(user.role, "candidate.manage");
  const lock = await podLock(r, cfg, id, actor.podId ?? null, c.availability);
  return (
    <AppShell user={user} active="/candidates" title={c.fullName} actions={<span className={`chip ${c.availability === "placed" ? "info" : "ok"}`}>{c.availability ?? "available"}</span>}>
      <div className="row small">
        <span className="chip">{c.candidateId}</span>
        <span className="chip">{c.headline}</span>
        <span className="chip">{c.yearsExperience} yrs</span>
        {c.location && <span className="chip">📍 {c.location}</span>}
        {c.consent?.status === "verified" ? <span className="chip ok">Consent verified</span> : <span className="chip warn">Consent not verified (job-board export)</span>}
        {c.exclusivityLock && <span className="chip lock">Exclusive to {podLabel(cfg, c.podId)}</span>}
        {c.confidentialityTier === "exec_band_L9" && <span className="chip bad">Confidential · exec_band_L9</span>}
        {otherPods > 0 && !lock && <span className="chip warn">Active in {otherPods} other pipeline(s)</span>}
        <SupplyTag c={c} />
        <QualityStrip c={c} />
        <PodLockBadge lock={lock} />
        {cfg.features.blindCvRedactor && can(user.role, "shortlist.share") && <Link className="btn sm primary" href={`/candidates/${c.candidateId}/blind`}>1-Click Blind CV</Link>}
      </div>
      <CollisionBanner lock={lock} />
      {c.quality?.codility && !c.quality.codility.pass && <div className="lockbanner"><strong>Quality gate:</strong> failed Codility ({c.quality.codility.score}/100) — do not pitch to a client without a re-test.</div>}
      <div className="two">
        <div className="stack">
          <div className="card card-b">
            <h3>Profile</h3>
            <table className="t small">
              <tbody>
                <tr><td className="muted">Email</td><td>{showContacts ? c.email ?? "—" : "hidden"}</td></tr>
                <tr><td className="muted">Phone</td><td>{showContacts ? c.phone ?? "—" : "hidden"}</td></tr>
                <tr><td className="muted">Skills</td><td>{(c.skills ?? []).join(", ") || "—"}</td></tr>
                <tr><td className="muted">Sources</td><td>{(c.sources ?? []).map((s) => `${s.board} (${fmtDate(s.at)})`).join(", ") || c.source}</td></tr>
                <tr><td className="muted">Added</td><td>{fmtDateTime(c.appliedAt)}</td></tr>
              </tbody>
            </table>
          </div>
          <div className="card card-b">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3>CV</h3>
              <IngestBadge c={c} />
            </div>
            <div className="stack" style={{ marginTop: 8 }}>
              {c.pages.map((p) => (
                <details key={p.page} open={p.page === 1}>
                  <summary className="small"><strong>Page {p.page}</strong>{!p.text.trim() && <span className="chip warn"> unreadable (scanned image) — review manually</span>}</summary>
                  <div className="cvpage">{p.text || "—"}</div>
                </details>
              ))}
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="card card-b">
            <h3>Pipelines</h3>
            {myApps.length === 0 && <p className="muted small">Not in any of your requisitions yet.</p>}
            {myApps.map((a) => (
              <div key={a.applicationId} className="row small" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--border)", padding: "6px 0" }}>
                <Link href={`/requisitions/${a.requisitionId}`}>{reqById.get(a.requisitionId)!.title}</Link>
                <span>
                  {a.band && <span className={`band ${a.band}`}>{a.band} · {a.score?.toFixed(2)}</span>} <span className={`chip ${STAGE_TONE[a.stage]}`}>{stageLabel(cfg, a.stage)}</span>
                </span>
              </div>
            ))}
            {can(user.role, "pipeline.move") && openReqs.length > 0 && c.availability !== "placed" && (
              <ActionForm action={addToRequisitionAction} className="row" resetOnSuccess>
                <input type="hidden" name="candidateId" value={c.candidateId} />
                <select className="input" name="requisitionId" defaultValue="" style={{ flex: 1 }}>
                  <option value="" disabled>Add to requisition…</option>
                  {openReqs.map((q) => <option key={q.requisitionId} value={q.requisitionId}>{q.title} · {q.code}</option>)}
                </select>
                <Submit className="btn">Add</Submit>
              </ActionForm>
            )}
          </div>
          {cfg.features.qualitySignals && can(user.role, "candidate.manage") && (
            <div className="card card-b">
              <h3>Quality signals</h3>
              <p className="small muted">Codility ≥ 60 = pass. English on the CEFR scale (C1+ = client-ready).</p>
              <ActionForm action={setQualityAction} className="row">
                <input type="hidden" name="candidateId" value={c.candidateId} />
                <input className="input" name="codility" type="number" min={0} max={100} placeholder="Codility score" defaultValue={c.quality?.codility?.score ?? ""} style={{ width: 150 }} />
                <select className="input" name="english" defaultValue={c.quality?.english ?? ""} style={{ width: 150 }}>
                  <option value="">English level…</option>
                  {["A2", "B1", "B2", "C1", "C2"].map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                <Submit className="btn sm">Save</Submit>
              </ActionForm>
            </div>
          )}
          <div className="card card-b">
            <h3>Notes <span className="chip lock small">🔒 {actor.podId ? `${podLabel(cfg, actor.podId)} only` : "talent team only"}</span></h3>
            {can(user.role, "notes.write") && (
              <ActionForm action={addNoteAction} className="stack" resetOnSuccess>
                <input type="hidden" name="candidateId" value={c.candidateId} />
                <textarea className="input" name="body" rows={3} placeholder="Call summary, client feedback, next step…" required />
                <div className="row"><Submit className="btn sm primary">Add note</Submit></div>
              </ActionForm>
            )}
            <div className="stack" style={{ marginTop: 10 }}>
              {notes.length === 0 && <span className="muted small">No notes from your team yet.</span>}
              {notes.map((n) => (
                <div key={n.noteId} className="ev">
                  <div className="src">{n.authorName} · {fmtDateTime(n.createdAt)}</div>
                  <div style={{ whiteSpace: "pre-wrap" }}>{n.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
