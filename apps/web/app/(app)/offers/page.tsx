import Link from "next/link";
import { maskNationalId } from "@pragmati/core";
import { offerOpAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDateTime, stageLabel } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function Offers() {
  const user = await requireTenantUser("offer.manage");
  const { cfg, actor } = user;
  const r = await repo();
  const reqs = new Map((await r.listRequisitions(actor)).map((q) => [q.requisitionId, q]));
  const offers = (await r.listOffers(cfg.tenantId)).filter((o) => reqs.has(o.requisitionId));
  const cands = new Map((await r.getCandidates(cfg.tenantId, offers.map((o) => o.candidateId))).map((c) => [c.candidateId, c]));
  const flags = await r.getFlags(cfg.tenantId);
  const held = offers.filter((o) => o.status === "held").length;
  return (
    <AppShell user={user} active="/offers" title={`Offers & hand-off to ${cfg.terminology.handoffSystemName}`}>
      {flags.simulate_payroll_lock && cfg.hiring.requiresNationalId && <div className="flash warn">{cfg.terminology.heldMessage}</div>}
      <div className="row">
        <span className="chip">{offers.length} offers</span>
        <span className="chip warn">{held} held</span>
        <span className="chip bad">{offers.filter((o) => o.status === "failed").length} failed</span>
        <span className="chip ok">{offers.filter((o) => o.status === "delivered").length} delivered</span>
        <span className="spacer" />
        {held > 0 && (
          <ActionForm action={offerOpAction}>
            <input type="hidden" name="op" value="release" />
            <Submit className="btn">Retry all held hand-offs now</Submit>
          </ActionForm>
        )}
      </div>
      <div className="card" style={{ overflow: "auto" }}>
        <table className="t">
          <thead><tr><th>Candidate</th><th>Requisition</th><th>Start</th><th>HCM fields</th><th>Status</th><th>Last hand-off</th><th>Actions</th></tr></thead>
          <tbody>
            {offers.map((o) => {
              const c = cands.get(o.candidateId);
              return (
                <tr key={o.offerId}>
                  <td>{c ? <Link href={`/candidates/${c.candidateId}`}>{c.fullName}</Link> : o.candidateId}<div className="small muted">{o.offerId}</div></td>
                  <td><Link href={`/requisitions/${o.requisitionId}`}>{reqs.get(o.requisitionId)?.title}</Link></td>
                  <td>{o.startDate}</td>
                  <td className="small">{cfg.hiring.requiresNationalId ? <>ID {maskNationalId(o.nationalId)}<br />{o.branchCode ?? "—"}</> : "not required"}</td>
                  <td>
                    <span className={`chip ${o.status === "delivered" ? "ok" : o.status === "held" ? "warn" : o.status === "cancelled" ? "" : "bad"}`}>{o.status === "delivered" ? stageLabel(cfg, "hired") : o.status}</span>
                    {o.errors.length > 0 && <div className="small" style={{ color: "var(--danger)" }}>{o.errors.map((e) => e.split(": ").slice(1).join(": ")).join(" ")}</div>}
                  </td>
                  <td className="small">{o.lastHandoff ? <>{o.lastHandoff.detail}<div className="muted">{fmtDateTime(o.lastHandoff.at)} · {o.lastHandoff.latencyMs} ms</div></> : "—"}</td>
                  <td>
                    {(o.status === "held" || o.status === "failed") && (
                      <ActionForm action={offerOpAction}>
                        <input type="hidden" name="op" value="retry" />
                        <input type="hidden" name="offerId" value={o.offerId} />
                        <Submit className="btn sm">Retry</Submit>
                      </ActionForm>
                    )}
                    {o.status !== "delivered" && o.status !== "cancelled" && (
                      <ActionForm action={offerOpAction}>
                        <input type="hidden" name="op" value="cancel" />
                        <input type="hidden" name="offerId" value={o.offerId} />
                        <input type="hidden" name="reason" value="cancelled from offers page" />
                        <Submit className="btn sm danger" confirm="Cancel this offer?">Cancel</Submit>
                      </ActionForm>
                    )}
                    {o.status === "delivered" && <span className="small muted">Contact HR to reverse</span>}
                  </td>
                </tr>
              );
            })}
            {offers.length === 0 && <tr><td colSpan={7} className="muted">No offers yet. Offers are made from the {stageLabel(cfg, "offer")} column of a requisition&apos;s pipeline.</td></tr>}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
