import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDateTime } from "@/lib/view";

export const dynamic = "force-dynamic";

const REASONS: Record<string, string> = {
  missing_name_and_contact: "No name and no email/phone",
  missing_contact: "No usable email or phone (phone format not recognised?)",
  matches_two_candidates: "Email and phone point to two different candidates",
  restricted_match: "Matches a record held for HR review",
};

export default async function ImportJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const user = await requireTenantUser("candidate.import");
  const { cfg, actor } = user;
  const { jobId } = await params;
  const r = await repo();
  const job = await r.getImport(cfg.tenantId, jobId);
  // Only the uploading pod (or a pod-less admin) sees a job's review rows.
  if (!job || (actor.podId && job.podId !== actor.podId)) notFound();
  return (
    <AppShell user={user} active="/imports" title={`Import ${job.jobId}`}>
      <div className="tiles">
        <div className="tile"><div className="k">Rows in file</div><div className="v">{job.total}</div></div>
        <div className="tile"><div className="k">New candidates</div><div className="v good">{job.created}</div></div>
        <div className="tile"><div className="k">Merged into existing</div><div className="v">{job.merged}</div></div>
        <div className="tile"><div className="k">Needs review</div><div className={`v ${job.needsReview.length ? "bad" : ""}`}>{job.needsReview.length}</div></div>
        <div className="tile"><div className="k">Processing time</div><div className="v">{job.durationMs} ms</div></div>
      </div>
      <div className="small muted">{job.filename} · {job.source} · {fmtDateTime(job.createdAt)}{job.requisitionId ? <> · added to <Link href={`/requisitions/${job.requisitionId}`}>{job.requisitionId}</Link></> : null}</div>
      <div className="card">
        <div className="card-h"><strong>Rows that need review</strong></div>
        <table className="t">
          <thead><tr><th>Row</th><th>Reason</th><th>What we received</th></tr></thead>
          <tbody>
            {job.needsReview.map((n) => (
              <tr key={n.rowNumber}>
                <td>{n.rowNumber}</td>
                <td>{REASONS[n.reason] ?? n.reason}</td>
                <td className="small mono">{n.reason === "restricted_match" ? "Held for HR review" : JSON.stringify(n.raw).slice(0, 220)}</td>
              </tr>
            ))}
            {job.needsReview.length === 0 && <tr><td colSpan={3} className="muted">Every row imported cleanly.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="row"><Link className="btn" href="/candidates">Open talent pool →</Link><Link className="btn" href="/imports">Back to imports</Link></div>
    </AppShell>
  );
}
