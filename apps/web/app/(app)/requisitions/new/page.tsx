import { createRequisitionAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { adaptersFor } from "@/lib/server";
import { podLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function NewRequisition() {
  const user = await requireTenantUser("requisition.manage");
  const { cfg, actor } = user;
  const hcm = adaptersFor(cfg).hcm;
  const positions = hcm.listPositions().filter((p) => p.tier === "standard" || actor.claims.includes("hr_exec_comp_authorized"));
  const branches = hcm.listBranches();
  return (
    <AppShell user={user} active="/requisitions" title="New requisition">
      <div className="card card-b" style={{ maxWidth: 920 }}>
        <ActionForm action={createRequisitionAction} className="stack">
          <div className="form-grid">
            <label className="field full"><span>Job title</span><input name="title" required placeholder={cfg.mode === "hcm_coupled" ? "Senior Operational Risk Officer" : "Go + PostgreSQL Backend Engineer"} /></label>
            <label className="field"><span>Local title (optional)</span><input name="titleLocal" placeholder="Tên vị trí tiếng Việt" /></label>
            <label className="field"><span>Location</span><input name="location" required placeholder="HCMC" /></label>
            <label className="field"><span>Minimum years</span><input name="minYears" type="number" min={0} max={30} defaultValue={3} /></label>
            <label className="field"><span>Openings</span><input name="openings" type="number" min={1} max={200} defaultValue={1} /></label>
            {positions.length > 0 && (
              <label className="field">
                <span>PeopleCore position</span>
                <select name="hcmPositionId" required defaultValue="">
                  <option value="" disabled>Choose a budgeted position…</option>
                  {positions.map((p) => <option key={p.positionId} value={p.positionId}>{p.label} · {p.costCenter}{p.tier !== "standard" ? " · confidential" : ""}</option>)}
                </select>
              </label>
            )}
            {branches.length > 0 && (
              <label className="field">
                <span>Branch</span>
                <select name="branchCode" defaultValue="">
                  <option value="">—</option>
                  {branches.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
                </select>
              </label>
            )}
            {cfg.pods?.length ? (
              actor.podId ? (
                <label className="field"><span>Client pod</span><input value={podLabel(cfg, actor.podId) ?? ""} disabled /><small>Recruiters open demand for their own pod.</small></label>
              ) : (
                <label className="field">
                  <span>Client pod</span>
                  <select name="podId" required defaultValue="">
                    <option value="" disabled>Choose a pod…</option>
                    {cfg.pods.map((p) => <option key={p.podId} value={p.podId}>{p.label}</option>)}
                  </select>
                </label>
              )
            ) : null}
            <label className="field full">
              <span>Required skills (weight 1–3, optional aliases in brackets)</span>
              <textarea name="skills" required placeholder={"go:3 (golang), postgresql:3 (postgres), redis:2, grpc:1"} />
              <small>3 = critical, 2 = core, 1 = nice to have. The AI scorer cites CV evidence for each skill and lists the missing ones.</small>
            </label>
            <label className="field full"><span>Job description</span><textarea name="jdText" placeholder="Responsibilities, team, client context…" /></label>
          </div>
          <div className="row"><Submit>Create requisition</Submit></div>
        </ActionForm>
      </div>
    </AppShell>
  );
}
