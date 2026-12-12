import Link from "next/link";
import { importAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDateTime } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function Imports() {
  const user = await requireTenantUser("candidate.import");
  const { cfg, actor } = user;
  const r = await repo();
  const jobs = await r.listImports(cfg.tenantId, actor.podId);
  const reqs = await r.listRequisitions(actor, { status: "open" });
  return (
    <AppShell user={user} active="/imports" title="Board imports">
      <div className="two">
        <div className="card card-b">
          <h3>Upload a job-board export</h3>
          <p className="small muted">
            Supported: <strong>ITviec</strong> JSON export, <strong>TopDev</strong> CSV, <strong>LinkedIn</strong> CSV, or any CSV with name / email / phone / skills / years / cv_text columns. Up to 10 MB — no 25-CV limit.
          </p>
          <ActionForm action={importAction} className="stack">
            <input className="input" type="file" name="file" accept=".csv,.json,.txt" required />
            <label className="field">
              <span>Also add every imported candidate to a requisition (optional)</span>
              <select name="requisitionId" defaultValue="">
                <option value="">— talent pool only —</option>
                {reqs.map((q) => <option key={q.requisitionId} value={q.requisitionId}>{q.title} · {q.code}</option>)}
              </select>
            </label>
            <div className="row"><Submit>Import</Submit></div>
          </ActionForm>
        </div>
        <div className="card card-b small">
          <h3>How imports work</h3>
          <ul style={{ paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Same person = same email <em>or</em> same phone (VN numbers normalised to +84). Never matched on names.</li>
            <li>Existing candidates are <strong>merged</strong>: new skills and board sources are added; contacts are kept.</li>
            <li>Rows without a name and contact, or matching two candidates, go to <strong>needs review</strong> — the rest of the file still imports.</li>
            <li>A match with a record you can&apos;t see (another pod&apos;s exclusive or a confidential executive) is never merged or revealed.</li>
            <li>Uploading the same file twice returns the same job (idempotent).</li>
            <li>Consent is never invented: imported candidates are marked &quot;consent not verified&quot;.</li>
          </ul>
          <p>Sample files: <a href="/samples/topdev_export_sample.csv" download>TopDev CSV</a> · <a href="/samples/itviec_export_sample.json" download>ITviec JSON</a> · <a href="/samples/linkedin_export_sample.csv" download>LinkedIn CSV</a></p>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><strong>Recent imports {actor.podId ? "(your pod)" : ""}</strong></div>
        <table className="t">
          <thead><tr><th>Job</th><th>File</th><th>Source</th><th>Rows</th><th>Created</th><th>Merged</th><th>Needs review</th><th>When</th></tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.jobId}>
                <td><Link href={`/imports/${j.jobId}`}>{j.jobId}</Link></td>
                <td className="small">{j.filename}</td>
                <td>{j.source}</td>
                <td>{j.total}</td>
                <td>{j.created}</td>
                <td>{j.merged}</td>
                <td>{j.needsReview.length ? <span className="chip warn">{j.needsReview.length}</span> : 0}</td>
                <td className="small">{fmtDateTime(j.createdAt)}</td>
              </tr>
            ))}
            {jobs.length === 0 && <tr><td colSpan={8} className="muted">No imports yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
