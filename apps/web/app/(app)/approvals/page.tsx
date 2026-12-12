import { maskName } from "@pragmati/core";
import { voteAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { adaptersFor, repo } from "@/lib/server";
import { approvalState } from "@/lib/workflow";
import { fmtDateTime } from "@/lib/view";

export const dynamic = "force-dynamic";

/** Approver inbox: decisions waiting on the signed-in approver's node. Identities masked. */
export default async function Approvals() {
  const user = await requireTenantUser("approval.vote");
  const { cfg } = user;
  const r = await repo();
  const flags = await r.getFlags(cfg.tenantId);
  const apps = await r.listApplications(cfg.tenantId, { stage: "in_review" });
  const items = [];
  for (const a of apps) {
    const req = await r.getRequisition(cfg.tenantId, a.requisitionId);
    if (!req) continue;
    const state = await approvalState(r, cfg, req, a);
    const myNode = state.nodes.find((n) => n.approverRole === user.role);
    if (!myNode) continue;
    const mine = state.votes.find((v) => v.node === myNode.node);
    const cand = await r.getCandidate(cfg.tenantId, a.candidateId);
    if (!cand || (cand.confidentialityTier === "exec_band_L9" && !user.claims.includes("hr_exec_comp_authorized"))) continue;
    const ev = a.evaluationId ? await r.getEvaluation(cfg.tenantId, a.evaluationId) : null;
    items.push({ a, req, state, myNode, mine, cand, ev });
  }
  const pending = items.filter((i) => !i.mine);
  const decided = (await r.listApplications(cfg.tenantId)).length; // for empty-state copy
  void decided;
  const hcm = adaptersFor(cfg).hcm;
  return (
    <AppShell user={user} active="/approvals" title="My approvals">
      {flags.simulate_payroll_lock && cfg.hiring.requiresNationalId && <div className="flash warn">The VN-PaySync payroll lock is active: approvals need a comment of at least 20 characters, and start dates move to the next cycle.</div>}
      <p className="muted small">You see masked identities and the AI evidence only. Every decision is hash-stamped, audited, and returned to the recruiter. SLA: decide within the hours shown.</p>
      {pending.length === 0 && <div className="card empty">Nothing is waiting for you. 🎉</div>}
      {pending.map(({ a, req, state, myNode, cand, ev }) => {
        const since = a.history.filter((h) => h.to === "in_review").at(-1)?.at;
        return (
          <div key={a.applicationId} className="card">
            <div className="card-h">
              <strong>{maskName(cand.fullName, cand.candidateId)}</strong>
              <span className="muted small">for {req.title} · {req.code}{hcm.describePosition(req) ? ` · ${hcm.describePosition(req)!.label}` : ""}</span>
              <span className="spacer" />
              {a.band && <span className={`band ${a.band}`}>Band {a.band} · {a.score?.toFixed(2)}</span>}
            </div>
            <div className="card-b two">
              <div className="small">
                <div className="kicker">Evidence (from the CV)</div>
                {(ev?.matched ?? []).slice(0, 6).map((m, i) => (
                  <div key={i} className="ev"><strong>{m.skill}</strong> <span className="src">page {m.page}</span> — “{m.snippet}”</div>
                ))}
                {(ev?.missing ?? []).map((m) => <div key={m} className="ev miss">Not evidenced: {m}</div>)}
                {!ev && <span className="muted">No AI evaluation on file.</span>}
                <div className="muted" style={{ marginTop: 6 }}>{cand.headline} · {cand.yearsExperience} yrs</div>
              </div>
              <div>
                <div className="kicker">Approval steps (parallel)</div>
                {state.nodes.map((n) => {
                  const v = state.votes.find((x) => x.node === n.node);
                  return <div key={n.node} className="small">{v ? (v.decision === "approved" ? "✔" : "✖") : "⏳"} {n.label} · SLA {n.slaHours}h</div>;
                })}
                <div className="small muted" style={{ marginTop: 4 }}>Waiting since {fmtDateTime(since)}</div>
                <ActionForm action={voteAction} className="stack" >
                  <input type="hidden" name="applicationId" value={a.applicationId} />
                  <input type="hidden" name="node" value={myNode.node} />
                  <textarea className="input" name="comment" rows={2} placeholder="Comment (required when declining or during the payroll lock)" />
                  <div className="row">
                    <Submit className="btn primary" name="decision" value="approved">Approve as {myNode.label}</Submit>
                    <Submit className="btn danger" name="decision" value="rejected">Decline</Submit>
                  </div>
                </ActionForm>
              </div>
            </div>
          </div>
        );
      })}
      {items.length > pending.length && (
        <div className="card">
          <div className="card-h"><strong>Decided by you (still in review)</strong></div>
          <div className="card-b small">
            {items.filter((i) => i.mine).map(({ a, cand, mine }) => (
              <div key={a.applicationId}>{maskName(cand.fullName, cand.candidateId)} — {mine!.decision} · {fmtDateTime(mine!.at)} · hash {mine!.decisionHash.slice(0, 10)}…</div>
            ))}
          </div>
        </div>
      )}
    </AppShell>
  );
}
