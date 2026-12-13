import Link from "next/link";
import { canSeeCandidate } from "@pragmati/core";
import { AppShell, Empty } from "@/components/AppShell";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { approvalState } from "@/lib/workflow";
import { daysSince, stageLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

/** Shortlists & guest links: everything human-confirmed and what reviewers decided. */
export default async function Shortlists() {
  const user = await requireTenantUser("shortlist.share");
  const { cfg, actor } = user;
  const r = await repo();
  const reqs = (await r.listRequisitions(actor)).filter((q) => q.status === "open" || q.status === "on_hold");
  const rows = [];
  for (const q of reqs) {
    const apps = (await r.listApplicationsByRequisition(cfg.tenantId, q.requisitionId)).filter((a) => a.stage === "shortlisted" || a.stage === "in_review" || a.stage === "offer");
    if (!apps.length) continue;
    const cands = new Map((await r.getCandidates(cfg.tenantId, apps.map((a) => a.candidateId))).filter((c) => canSeeCandidate(actor, c)).map((c) => [c.candidateId, c]));
    const items = [];
    for (const a of apps.filter((x) => cands.has(x.candidateId))) {
      const st = a.stage === "in_review" ? await approvalState(r, cfg, q, a) : null;
      items.push({ a, c: cands.get(a.candidateId)!, st });
    }
    rows.push({ q, items });
  }
  return (
    <AppShell user={user} active="/shortlists" title={cfg.ui.shellLayout === "top_nav" ? "Shortlists & Guest Links" : "Shortlists & review links"}>
      <div className="govstrip">
        <span>Review links are seat-less, expire after {cfg.policy.guestLinkTtlHours}h, and only ever carry {cfg.features.blindCvRedactor ? "server-generated blind profiles" : "masked, Decree 13-safe profiles"}.</span>
        <span>Reviewer: {cfg.terminology.reviewerRole}</span>
      </div>
      {rows.length === 0 && <Empty>No shortlisted candidates yet. Shortlist candidates from a pipeline to share them.</Empty>}
      {rows.map(({ q, items }) => (
        <div key={q.requisitionId} className="card">
          <div className="card-h">
            <Link href={`/requisitions/${q.requisitionId}`}><strong>{q.title}</strong></Link>
            <span className="chip">{q.code}</span>
            <span className="spacer" />
            <Link className="btn sm" href={`/requisitions/${q.requisitionId}`}>Open pipeline / create link →</Link>
          </div>
          <table className="t">
            <thead><tr><th>Candidate</th><th>AI band</th><th>Stage</th><th>Reviewer status</th><th>In stage</th></tr></thead>
            <tbody>
              {items.map(({ a, c, st }) => {
                const guest = st?.votes.find((v) => v.actor.startsWith("guest:"));
                return (
                  <tr key={a.applicationId}>
                    <td><Link href={`/candidates/${c.candidateId}`}>{c.fullName}</Link><div className="small muted">{c.headline}</div></td>
                    <td>{a.band ? <span className={`band ${a.band}`}>{a.band} · {a.score?.toFixed(2)}</span> : "—"}</td>
                    <td><span className="chip">{stageLabel(cfg, a.stage)}</span></td>
                    <td className="small">
                      {a.stage === "shortlisted" && "Not shared yet"}
                      {a.stage === "in_review" && (guest ? <span className={`chip ${guest.decision === "approved" ? "ok" : "bad"}`}>{guest.decision}</span> : a.clientHold ? <span className="chip warn" title={a.clientHold.comment ?? ""}>On hold{a.clientHold.comment ? `: ${a.clientHold.comment}` : ""}</span> : <span className="chip info">Awaiting {cfg.terminology.reviewerRole}</span>)}
                      {a.stage === "offer" && <span className="chip ok">Approved</span>}
                    </td>
                    <td className="small num">{daysSince(a.updatedAt)}d</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </AppShell>
  );
}
