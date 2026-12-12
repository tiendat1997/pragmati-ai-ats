import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDateTime } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser("audit.view");
  const q = ((await searchParams).q ?? "").toLowerCase();
  const r = await repo();
  const entries = (await r.listAudit(user.tenantId ?? "platform", 500)).filter((e) => !q || `${e.action} ${e.target} ${e.actorId} ${e.detail}`.toLowerCase().includes(q));
  return (
    <AppShell user={user} active="/admin/audit" title="Audit log">
      <form className="row" action="/admin/audit">
        <input className="input" name="q" defaultValue={q} placeholder="Filter: LOGIN, STAGE_REJECTED, HANDOFF…" style={{ maxWidth: 360 }} />
        <button className="btn" type="submit">Filter</button>
        <span className="small muted">Append-only; each entry hashes the previous one (tamper-evident). Export for SBV / Decree 13 reviews from the API: GET /api/audit.</span>
      </form>
      <div className="card" style={{ overflow: "auto" }}>
        <table className="t">
          <thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Target</th><th>Detail</th><th>Hash</th></tr></thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.auditId}>
                <td className="small">{fmtDateTime(e.at)}</td>
                <td><strong className="small">{e.action}</strong></td>
                <td className="small mono">{e.actorId}<div className="muted">{e.role}</div></td>
                <td className="small mono">{e.target}</td>
                <td className="small">{e.detail}</td>
                <td className="small mono">{e.hash.slice(0, 10)}…</td>
              </tr>
            ))}
            {entries.length === 0 && <tr><td colSpan={6} className="muted">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
