import Link from "next/link";
import { can, ACTIVE_STAGES } from "@pragmati/core";
import { AppShell } from "@/components/AppShell";
import { requireTenantUser } from "@/lib/auth";
import { adaptersFor, repo } from "@/lib/server";
import { fmtDate, podLabel, stageLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function Requisitions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireTenantUser("requisition.view");
  const { cfg, actor } = user;
  const sp = await searchParams;
  const status = sp.status ?? "open";
  const r = await repo();
  const reqs = await r.listRequisitions(actor, status === "all" ? {} : { status });
  const apps = await r.listApplications(cfg.tenantId);
  const hcm = adaptersFor(cfg).hcm;
  return (
    <AppShell user={user} active="/requisitions" title={cfg.terminology.requisition} actions={can(user.role, "requisition.manage") ? <Link className="btn primary sm" href="/requisitions/new">+ New requisition</Link> : null}>
      <div className="row">
        {["open", "on_hold", "filled", "closed", "all"].map((s) => (
          <Link key={s} className={`tab ${status === s ? "on" : ""}`} href={`/requisitions?status=${s}`}>{s.replace("_", " ")}</Link>
        ))}
        <span className="spacer" />
        {actor.podId && <span className="chip lock">🔒 Showing your pod only: {podLabel(cfg, actor.podId)}</span>}
      </div>
      <div className="card" style={{ overflow: "auto" }}>
        <table className="t">
          <thead>
            <tr>
              <th>Requisition</th>
              <th>{cfg.mode === "hcm_coupled" ? "PeopleCore position" : "Client pod"}</th>
              <th>Openings</th>
              {ACTIVE_STAGES.map((s) => <th key={s}>{stageLabel(cfg, s)}</th>)}
              <th>{stageLabel(cfg, "hired")}</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {reqs.map((q) => {
              const qa = apps.filter((a) => a.requisitionId === q.requisitionId);
              return (
                <tr key={q.requisitionId}>
                  <td>
                    <Link href={`/requisitions/${q.requisitionId}`}><strong>{q.title}</strong></Link>
                    <div className="small muted">{q.code} · {q.location}{q.source === "erp_api" ? " · via ERP API" : ""}</div>
                    {q.confidentialityTier === "exec_band_L9" && <span className="chip bad small">Confidential · exec_band_L9</span>}
                  </td>
                  <td className="small">{cfg.mode === "hcm_coupled" ? hcm.describePosition(q)?.label ?? "—" : podLabel(cfg, q.podId) ?? "—"}</td>
                  <td>{q.openings}</td>
                  {ACTIVE_STAGES.map((s) => <td key={s}>{qa.filter((a) => a.stage === s).length || "·"}</td>)}
                  <td>{qa.filter((a) => a.stage === "hired").length || "·"}</td>
                  <td className="small">{fmtDate(q.createdAt)}</td>
                </tr>
              );
            })}
            {reqs.length === 0 && (
              <tr><td colSpan={10} className="muted">No {status === "all" ? "" : status.replace("_", " ")} requisitions.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
