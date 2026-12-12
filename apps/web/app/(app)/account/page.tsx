import { ROLE_LABELS } from "@pragmati/core";
import { changePasswordAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function Account() {
  const user = await requireUser();
  return (
    <AppShell user={user} active="/account" title="My account">
      <div className="two">
        <div className="card card-b">
          <h3>Profile</h3>
          <table className="t small">
            <tbody>
              <tr><td className="muted">Name</td><td>{user.name}</td></tr>
              <tr><td className="muted">Email</td><td>{user.email}</td></tr>
              <tr><td className="muted">Organisation</td><td>{user.cfg?.name ?? "Pragmati (platform)"}</td></tr>
              <tr><td className="muted">Role</td><td>{ROLE_LABELS[user.role]}</td></tr>
              {user.podId && <tr><td className="muted">Pod</td><td>{user.podId}</td></tr>}
              <tr><td className="muted">Last sign-in</td><td>{fmtDateTime(user.lastLoginAt)}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="card card-b">
          <h3>Change password</h3>
          <ActionForm action={changePasswordAction} className="stack" resetOnSuccess>
            <label className="field"><span>Current password</span><input name="current" type="password" autoComplete="current-password" required /></label>
            <label className="field"><span>New password</span><input name="next" type="password" autoComplete="new-password" required minLength={10} /><small>At least 10 characters with letters and a digit.</small></label>
            <label className="field"><span>Confirm new password</span><input name="confirm" type="password" autoComplete="new-password" required /></label>
            <div className="row"><Submit>Change password</Submit></div>
          </ActionForm>
        </div>
      </div>
    </AppShell>
  );
}
