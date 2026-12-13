import Link from "next/link";
import { can } from "@pragmati/core";
import { addToRequisitionAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";
import { fmtDate } from "@/lib/view";
import { IngestBadge, PodLockBadge, QualityStrip, SupplyTag } from "@/components/signals";
import { podLockFor } from "@pragmati/core";

export const dynamic = "force-dynamic";

export default async function Candidates({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireTenantUser("candidate.view");
  const { cfg, actor } = user;
  const sp = await searchParams;
  const r = await repo();
  const results = await r.searchCandidates(actor, { text: sp.q, skill: sp.skill, availability: sp.availability || undefined, supply: sp.supply || undefined, limit: 200 });
  const lockMap = new Map<string, ReturnType<typeof podLockFor> | null>();
  if (cfg.features.multiPodLocking) {
    const allApps = await Promise.all(results.map((c) => r.listApplicationsByCandidate(cfg.tenantId, c.candidateId)));
    results.forEach((c, i) => lockMap.set(c.candidateId, podLockFor(allApps[i].map((a) => ({ stage: a.stage, podId: a.podId ?? null })), actor.podId ?? null, c.availability)));
  }
  const addTo = sp.addTo ? await r.getRequisition(cfg.tenantId, sp.addTo) : null;
  const existing = addTo ? new Set((await r.listApplicationsByRequisition(cfg.tenantId, addTo.requisitionId)).map((a) => a.candidateId)) : new Set<string>();
  return (
    <AppShell
      user={user}
      active="/candidates"
      title={cfg.terminology.candidatePool}
      actions={
        can(user.role, "candidate.manage") ? (
          <>
            <Link className="btn sm" href="/imports">⇪ Import board export</Link>
            <Link className="btn primary sm" href={`/candidates/new${addTo ? `?requisitionId=${addTo.requisitionId}` : ""}`}>+ Add candidate</Link>
          </>
        ) : null
      }
    >
      {addTo && (
        <div className="flash ok">
          Adding candidates to <strong>{addTo.title}</strong> ({addTo.code}). <Link href={`/requisitions/${addTo.requisitionId}`}>Back to pipeline →</Link>
        </div>
      )}
      <form className="card card-b row" action="/candidates">
        {addTo && <input type="hidden" name="addTo" value={addTo.requisitionId} />}
        <input className="input" style={{ flex: 2, minWidth: 220 }} name="q" defaultValue={sp.q} placeholder="Search name, headline, skill, location…" />
        <input className="input" style={{ flex: 1, minWidth: 140 }} name="skill" defaultValue={sp.skill} placeholder="Exact skill (e.g. go)" />
        <select className="input" style={{ width: 170 }} name="availability" defaultValue={sp.availability ?? ""}>
          <option value="">Any availability</option>
          <option value="available">Available</option>
          <option value="placed">Placed</option>
        </select>
        {(cfg.features.benchSupply || cfg.features.agencyOwnership) && (
          <select className="input" style={{ width: 210 }} name="supply" defaultValue={sp.supply ?? ""}>
            <option value="">All supply (external + bench)</option>
            <option value="internal_bench">{cfg.terminology.internalSupply}</option>
            <option value="external_direct">External direct</option>
            <option value="external_agency">External agency</option>
          </select>
        )}
        <button className="btn primary" type="submit">Search</button>
        {actor.podId && <span className="chip info small">🔒 Shared pool across pods; other pods&apos; exclusive candidates and notes stay hidden</span>}
      </form>
      <div className="card" style={{ overflow: "auto" }}>
        <table className="t">
          <thead>
            <tr><th>Candidate</th><th>Experience</th><th>Skills</th><th>Source</th><th>Consent</th><th>Status</th><th>Added</th>{addTo && <th />}</tr>
          </thead>
          <tbody>
            {results.map((c) => (
              <tr key={c.candidateId}>
                <td>
                  <Link href={`/candidates/${c.candidateId}`}><strong>{c.fullName}</strong></Link>
                  <div className="small muted">{c.headline}</div>
                  {c.confidentialityTier === "exec_band_L9" && <span className="chip bad small">exec_band_L9</span>}
                  <div className="row small" style={{ marginTop: 3 }}>
                    <SupplyTag c={c} />
                    <QualityStrip c={c} />
                    <PodLockBadge lock={lockMap.get(c.candidateId) ?? null} />
                    {c.extraction && c.extraction.status !== "full" && <IngestBadge c={c} />}
                  </div>
                </td>
                <td>{c.yearsExperience} yrs</td>
                <td className="small">{(c.skills ?? []).slice(0, 6).join(", ") || "—"}</td>
                <td className="small">{(c.sources ?? []).map((s) => s.board).filter((v, i, a) => a.indexOf(v) === i).join(", ") || c.source}</td>
                <td>{c.consent?.status === "verified" ? <span className="chip ok">verified</span> : <span className="chip warn">not verified</span>}</td>
                <td><span className={`chip ${c.availability === "placed" ? "info" : ""}`}>{c.availability ?? "available"}</span></td>
                <td className="small">{fmtDate(c.appliedAt)}</td>
                {addTo && (
                  <td>
                    {existing.has(c.candidateId) ? (
                      <span className="chip">in pipeline</span>
                    ) : (
                      <ActionForm action={addToRequisitionAction}>
                        <input type="hidden" name="candidateId" value={c.candidateId} />
                        <input type="hidden" name="requisitionId" value={addTo.requisitionId} />
                        <Submit className="btn sm">+ Add</Submit>
                      </ActionForm>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {results.length === 0 && <tr><td colSpan={8} className="muted">No candidates match.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small muted">Showing up to 200 results visible to your role. Duplicates across job boards are merged on email or phone.</p>
    </AppShell>
  );
}
