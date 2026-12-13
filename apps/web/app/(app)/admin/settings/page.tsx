import { breakerFor, can } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { resetDemoDataAction, setFlagsAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { repo } from "@/lib/server";

export const dynamic = "force-dynamic";

function Toggle({ tenantId, flag, on, label, hint, danger }: { tenantId: string; flag: string; on: boolean; label: string; hint: string; danger?: boolean }) {
  return (
    <div className="row" style={{ justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
      <div>
        <strong>{label}</strong>
        <div className="small muted">{hint}</div>
      </div>
      <ActionForm action={setFlagsAction}>
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name={flag} value={on ? "false" : "true"} />
        <Submit className={`btn sm ${on && danger ? "danger" : on ? "primary" : ""}`}>{on ? "ON — turn off" : "OFF — turn on"}</Submit>
      </ActionForm>
    </div>
  );
}

export default async function Settings() {
  const user = await requireUser("settings.manage");
  const r = await repo();
  const tenants = user.cfg ? [user.cfg] : Object.values(TENANTS);
  const rows = await Promise.all(tenants.map(async (cfg) => ({ cfg, flags: await r.getFlags(cfg.tenantId), circuit: breakerFor(cfg.tenantId).state() })));
  return (
    <AppShell user={user} active="/admin/settings" title="AI & operational controls">
      <p className="muted small">Each organisation has its own flags and circuit breaker — turning AI off for one never affects another. Every change is audited and emits a telemetry event.</p>
      <div className={rows.length > 1 ? "two" : ""}>
        {rows.map(({ cfg, flags, circuit }) => (
          <div key={cfg.tenantId} className="card">
            <div className="card-h" style={{ borderTop: `4px solid ${cfg.theme.colorPrimary}`, borderRadius: "8px 8px 0 0" }}>
              <strong>{cfg.name}</strong>
              <span className="spacer" />
              <span className={`chip ${circuit === "CLOSED" ? "ok" : "bad"}`}>LLM circuit {circuit}</span>
            </div>
            <div className="card-b">
              <Toggle tenantId={cfg.tenantId} flag="ai_screening_enabled" on={flags.ai_screening_enabled} label="AI screening (kill-switch)" hint="Off → the LLM is never called; the deterministic scorer runs and results need human verification." />
              <Toggle tenantId={cfg.tenantId} flag="guest_review_enabled" on={flags.guest_review_enabled} label="Seat-less review links" hint="External / non-HR reviewers via time-boxed, masked links." />
              <Toggle danger tenantId={cfg.tenantId} flag="simulate_payroll_lock" on={flags.simulate_payroll_lock} label={cfg.hiring.requiresNationalId ? "VN-PaySync 48h payroll lock" : `ERP nightly maintenance lock (${cfg.integration.maintenanceWindowIct ?? "01:00-01:30"} ICT)`} hint={cfg.hiring.requiresNationalId ? "On: hand-offs are held and approvals need a comment. Turning it off releases held hand-offs automatically." : "On: placement syncs are queued in the outbox (never dropped). The real window is also enforced by clock. Turning it off replays queued syncs."} />
              <Toggle danger tenantId={cfg.tenantId} flag="simulate_llm_outage" on={flags.simulate_llm_outage} label="Chaos test: simulate LLM outage" hint="Upstream errors → circuit opens → deterministic fallback with zero failed screenings." />
              <ActionForm action={setFlagsAction} className="form-grid" >
                <input type="hidden" name="tenantId" value={cfg.tenantId} />
                <label className="field"><span>LLM re-rank top-K</span><input name="llm_rerank_top_k" type="number" min={0} max={25} defaultValue={flags.llm_rerank_top_k} /><small>Only the K best Tier-1 candidates reach the LLM.</small></label>
                <label className="field"><span>Daily AI budget (USD)</span><input name="daily_ai_budget_usd" type="number" min={0} max={1000} step="0.5" defaultValue={flags.daily_ai_budget_usd} /><small>Over budget → $0 deterministic fallback.</small></label>
                <label className="check"><input type="checkbox" name="clearCache" value="1" /> Clear the AI score cache</label>
                <div className="row"><Submit className="btn">Save limits</Submit></div>
              </ActionForm>
              {cfg.integration.webhookPath && (
                <div className="small" style={{ marginTop: 12 }}>
                  <div className="kicker">Bench ERP integration</div>
                  <div>Inbound demand: <code>POST /api/v1/erp/requisitions</code> — HMAC-signed (<code>X-Pragmati-Timestamp</code>, <code>X-Pragmati-Signature: sha256=HMAC(secret, ts.body)</code>), idempotent on <code>demand_id</code>.</div>
                  <div>Outbound placement: signed <code>candidate.placed</code> webhook, SLA &lt; {cfg.integration.webhookSlaMs} ms.</div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      {can(user.role, "platform.manage") && (
        <div className="card card-b">
          <h3>Reset pilot data</h3>
          <p className="small muted">Restores the seed for both organisations (requisitions, candidates, users and passwords). Everyone is signed out.</p>
          <ActionForm action={resetDemoDataAction} className="row">
            <input className="input" name="confirm" placeholder="Type RESET" style={{ width: 160 }} />
            <Submit className="btn danger">Reset all data</Submit>
          </ActionForm>
        </div>
      )}
    </AppShell>
  );
}
