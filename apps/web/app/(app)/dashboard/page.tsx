import Link from "next/link";
import { can, canSeeCandidate, ACTIVE_STAGES } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDateTime, stageLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const r = await repo();
  const denied = sp.denied ? <div className="flash warn">You don&apos;t have access to that page with your role.</div> : null;

  // ---------------- Pragmati platform staff: no candidate data, only operations
  if (!user.cfg || !user.actor) {
    const tenants = await Promise.all(
      Object.values(TENANTS).map(async (cfg) => ({ cfg, flags: await r.getFlags(cfg.tenantId), users: (await r.listUsers(cfg.tenantId)).length, candidates: await r.countCandidates(cfg.tenantId) })),
    );
    return (
      <AppShell user={user} active="/dashboard" title="Platform overview">
        {denied}
        <p className="muted">As Pragmati platform staff you operate tenants (AI controls, audit, impact) but cannot open any customer&apos;s candidate data.</p>
        <div className="two">
          {tenants.map((t) => (
            <div key={t.cfg.tenantId} className="card">
              <div className="card-h" style={{ borderTop: `4px solid ${t.cfg.theme.colorPrimary}`, borderRadius: "8px 8px 0 0" }}>
                <strong>{t.cfg.name}</strong>
                <span className="chip info">{t.cfg.mode}</span>
              </div>
              <div className="card-b stack">
                <div className="tiles">
                  <div className="tile"><div className="k">Users</div><div className="v">{t.users}</div></div>
                  <div className="tile"><div className="k">Candidates</div><div className="v">{t.candidates}</div></div>
                </div>
                <div className="row small">
                  <span className={`chip ${t.flags.ai_screening_enabled ? "ok" : "bad"}`}>AI {t.flags.ai_screening_enabled ? "on" : "off (kill-switch)"}</span>
                  {t.flags.simulate_llm_outage && <span className="chip warn">LLM outage simulated</span>}
                  {t.flags.simulate_payroll_lock && <span className="chip warn">Payroll lock</span>}
                  <span className="chip">top-K {t.flags.llm_rerank_top_k}</span>
                </div>
                <Link className="btn" href="/admin/settings">Manage controls →</Link>
              </div>
            </div>
          ))}
        </div>
      </AppShell>
    );
  }

  const { cfg, actor } = user;
  // ---------------- Approvers: their queue
  if (can(user.role, "approval.vote") && !can(user.role, "pipeline.move")) {
    const apps = await r.listApplications(cfg.tenantId, { stage: "in_review" });
    return (
      <AppShell user={user} active="/dashboard" title={`Welcome, ${user.name.split(" ").slice(-1)[0]}`}>
        {denied}
        <div className="tiles">
          <div className="tile"><div className="k">Waiting for your decision</div><div className="v">{apps.length}</div><Link href="/approvals">Open my approvals →</Link></div>
        </div>
        <p className="muted">Candidates are shown with masked identities. Each decision is hash-stamped and audited.</p>
      </AppShell>
    );
  }

  const reqs = await r.listRequisitions(actor);
  const allApps = await r.listApplications(cfg.tenantId);
  const reqIds = new Set(reqs.map((q) => q.requisitionId));
  const apps = allApps.filter((a) => reqIds.has(a.requisitionId));
  const by = (s: string) => apps.filter((a) => a.stage === s).length;
  const offers = await r.listOffers(cfg.tenantId);
  const myOffers = offers.filter((o) => reqIds.has(o.requisitionId));
  const pool = await r.searchCandidates(actor, { limit: 1000 });
  const events = (await r.listEvents(cfg.tenantId, 400)).filter((e) => e.name === "screening_batch_completed");
  const flags = await r.getFlags(cfg.tenantId);

  return (
    <AppShell
      user={user}
      active="/dashboard"
      title={`Good day, ${user.name.split(" ").slice(-1)[0]}`}
      actions={
        can(user.role, "requisition.manage") ? (
          <Link className="btn primary sm" href="/requisitions/new">+ New requisition</Link>
        ) : null
      }
    >
      {denied}
      {!flags.ai_screening_enabled && <div className="flash bad">AI screening is switched off for {cfg.name} (kill-switch). Screening uses the deterministic scorer only.</div>}
      {flags.simulate_payroll_lock && cfg.hiring.requiresNationalId && <div className="flash warn">{cfg.terminology.heldMessage}</div>}
      <div className="tiles">
        <div className="tile"><div className="k">Open requisitions</div><div className="v">{reqs.filter((q) => q.status === "open").length}</div><Link href="/requisitions">View all →</Link></div>
        <div className="tile"><div className="k">Talent pool (visible to you)</div><div className="v">{pool.filter((c) => canSeeCandidate(actor, c)).length}</div><Link href="/candidates">Search →</Link></div>
        <div className="tile"><div className="k">{stageLabel(cfg, "shortlisted")}</div><div className="v">{by("shortlisted")}</div></div>
        <div className="tile"><div className="k">{stageLabel(cfg, "in_review")}</div><div className="v">{by("in_review")}</div></div>
        <div className="tile"><div className="k">{stageLabel(cfg, "offer")}</div><div className="v">{by("offer")}</div><Link href="/offers">Offers →</Link></div>
        <div className="tile"><div className="k">{stageLabel(cfg, "hired")} (total)</div><div className="v">{by("hired")}</div></div>
        <div className="tile"><div className="k">Hand-offs held</div><div className="v">{myOffers.filter((o) => o.status === "held").length}</div></div>
        <div className="tile"><div className="k">AI screening runs</div><div className="v">{events.length}</div><Link href="/insights">Impact →</Link></div>
      </div>

      <div className="card">
        <div className="card-h"><strong>Your requisitions</strong><span className="spacer" /><Link href="/requisitions" className="small">All requisitions →</Link></div>
        <div style={{ overflow: "auto" }}>
          <table className="t">
            <thead>
              <tr>
                <th>Requisition</th>
                {ACTIVE_STAGES.map((s) => <th key={s}>{stageLabel(cfg, s)}</th>)}
                <th>{stageLabel(cfg, "hired")}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {reqs.slice(0, 12).map((q) => {
                const qa = apps.filter((a) => a.requisitionId === q.requisitionId);
                return (
                  <tr key={q.requisitionId}>
                    <td><Link href={`/requisitions/${q.requisitionId}`}><strong>{q.title}</strong></Link><div className="small muted">{q.code}</div></td>
                    {ACTIVE_STAGES.map((s) => <td key={s}>{qa.filter((a) => a.stage === s).length || "·"}</td>)}
                    <td>{qa.filter((a) => a.stage === "hired").length || "·"}</td>
                    <td><span className="chip">{q.status}</span></td>
                  </tr>
                );
              })}
              {reqs.length === 0 && <tr><td colSpan={8} className="muted">No requisitions yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-h"><strong>Recent hand-offs</strong></div>
        <div className="card-b">
          {myOffers.length === 0 && <span className="muted">No offers yet.</span>}
          {myOffers.slice(0, 6).map((o) => (
            <div key={o.offerId} className="row small" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--border)", padding: "6px 0" }}>
              <span>{o.offerId} · start {o.startDate}</span>
              <span className={`chip ${o.status === "delivered" ? "ok" : o.status === "held" ? "warn" : o.status === "cancelled" ? "" : "bad"}`}>{o.status}</span>
              <span className="muted">{fmtDateTime(o.updatedAt)}</span>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
