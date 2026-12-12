import { ROLE_LABELS, type Role } from "@pragmati/core";
import { createUserAction, userOpAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDateTime, podLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

const TENANT_ROLES: Role[] = ["tenant_admin", "recruiter", "hr_exec", "hiring_manager", "branch_manager", "risk_committee"];

export default async function Users() {
  const user = await requireTenantUser("users.manage");
  const { cfg } = user;
  const r = await repo();
  const users = await r.listUsers(cfg.tenantId);
  const roles = TENANT_ROLES.filter((x) => cfg.adapters.approval === "matrix_quorum" || (x !== "branch_manager" && x !== "risk_committee"));
  return (
    <AppShell user={user} active="/admin/users" title={`Users · ${cfg.name}`}>
      <div className="card card-b">
        <h3>Invite a staff member</h3>
        <ActionForm
          action={createUserAction}
          className="stack"
          resetOnSuccess
          revealTempPassword
        >
          <div className="form-grid">
            <label className="field"><span>Name</span><input name="name" required /></label>
            <label className="field"><span>Work email</span><input name="email" type="email" required /></label>
            <label className="field"><span>Title</span><input name="title" placeholder="Recruiter" /></label>
            <label className="field">
              <span>Role</span>
              <select name="role" defaultValue="recruiter">
                {roles.map((x) => <option key={x} value={x}>{ROLE_LABELS[x]}</option>)}
              </select>
            </label>
            {cfg.pods?.length ? (
              <label className="field">
                <span>Pod</span>
                <select name="podId" defaultValue="">
                  <option value="">All pods (no pod scope)</option>
                  {cfg.pods.map((p) => <option key={p.podId} value={p.podId}>{p.label}</option>)}
                </select>
              </label>
            ) : null}
            {user.claims.includes("hr_exec_comp_authorized") && <label className="check"><input type="checkbox" name="execClaim" /> May see confidential executive roles</label>}
          </div>
          <div className="row"><Submit>Create user</Submit></div>
        </ActionForm>
      </div>
      <div className="card" style={{ overflow: "auto" }}>
        <table className="t">
          <thead><tr><th>User</th><th>Role & scope</th><th>Status</th><th>Last sign-in</th><th>Manage</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.userId}>
                <td><strong>{u.name}</strong><div className="small muted">{u.email}{u.title ? ` · ${u.title}` : ""}</div></td>
                <td className="small">{ROLE_LABELS[u.role]}{u.podId ? ` · ${podLabel(cfg, u.podId)}` : ""}{u.claims.length ? <div><span className="chip lock">exec access</span></div> : null}</td>
                <td>{u.active ? <span className="chip ok">active</span> : <span className="chip bad">deactivated</span>}{u.lockedUntil && u.lockedUntil > new Date().toISOString() ? <span className="chip warn">locked</span> : null}</td>
                <td className="small">{fmtDateTime(u.lastLoginAt)}</td>
                <td>
                  {u.userId === user.userId ? (
                    <span className="small muted">you</span>
                  ) : (
                    <div className="stack" style={{ gap: 6 }}>
                      <ActionForm action={userOpAction} className="row">
                        <input type="hidden" name="userId" value={u.userId} />
                        <input type="hidden" name="op" value="role" />
                        <select className="input" name="role" defaultValue={u.role} style={{ width: 170 }}>
                          {roles.map((x) => <option key={x} value={x}>{ROLE_LABELS[x]}</option>)}
                        </select>
                        {cfg.pods?.length ? (
                          <select className="input" name="podId" defaultValue={u.podId ?? ""} style={{ width: 150 }}>
                            <option value="">All pods</option>
                            {cfg.pods.map((p) => <option key={p.podId} value={p.podId}>{p.label}</option>)}
                          </select>
                        ) : null}
                        <Submit className="btn sm">Save</Submit>
                      </ActionForm>
                      <div className="row">
                        <ActionForm action={userOpAction}>
                          <input type="hidden" name="userId" value={u.userId} />
                          <input type="hidden" name="op" value={u.active ? "deactivate" : "activate"} />
                          <Submit className={`btn sm ${u.active ? "danger" : ""}`}>{u.active ? "Deactivate" : "Reactivate"}</Submit>
                        </ActionForm>
                        <ActionForm action={userOpAction} revealTempPassword>
                          <input type="hidden" name="userId" value={u.userId} />
                          <input type="hidden" name="op" value="reset" />
                          <Submit className="btn sm">Reset password</Submit>
                        </ActionForm>
                      </div>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
