import { createCandidateAction } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { ActionForm, Submit } from "@/components/ui";
import { requireTenantUser } from "@/lib/auth";
import { repo } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function NewCandidate({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireTenantUser("candidate.manage");
  const { actor, cfg } = user;
  const sp = await searchParams;
  const r = await repo();
  const reqs = await r.listRequisitions(actor, { status: "open" });
  return (
    <AppShell user={user} active="/candidates" title="Add candidate">
      <div className="card card-b" style={{ maxWidth: 960 }}>
        <ActionForm action={createCandidateAction} className="stack">
          <div className="form-grid">
            <label className="field"><span>Full name</span><input name="fullName" required placeholder="Nguyễn Văn A" /></label>
            <label className="field"><span>Email</span><input name="email" type="email" placeholder="name@example.vn" /></label>
            <label className="field"><span>Phone</span><input name="phone" placeholder="0901 234 567 or +84…" /></label>
            <label className="field"><span>Location</span><input name="location" placeholder="HCMC" /></label>
            <label className="field"><span>Headline</span><input name="headline" placeholder="Senior Backend Engineer" /></label>
            <label className="field"><span>Years of experience</span><input name="yearsExperience" type="number" min={0} max={50} step="0.5" defaultValue={3} /></label>
            <label className="field full"><span>Skills (comma separated)</span><input name="skills" placeholder="go, postgresql, redis" /></label>
            <label className="field full">
              <span>CV file (PDF or TXT, up to 8 MB)</span>
              <input name="cv" type="file" accept=".pdf,.txt,application/pdf,text/plain" />
              <small>Every page is extracted — no truncation. Or paste the CV text below.</small>
            </label>
            <label className="field full"><span>CV text (if no file)</span><textarea name="cvText" placeholder="Paste the CV text…" /></label>
            <label className="field">
              <span>Add to requisition (optional)</span>
              <select name="requisitionId" defaultValue={sp.requisitionId ?? ""}>
                <option value="">—</option>
                {reqs.map((q) => <option key={q.requisitionId} value={q.requisitionId}>{q.title} · {q.code}</option>)}
              </select>
            </label>
            {(cfg.features.benchSupply || cfg.features.agencyOwnership) && (
              <>
                <label className="field">
                  <span>Supply source</span>
                  <select name="supplyType" defaultValue="external_direct">
                    <option value="external_direct">External direct</option>
                    {cfg.features.benchSupply && <option value="internal_bench">{cfg.terminology.internalSupply}</option>}
                    {cfg.features.agencyOwnership && <option value="external_agency">External headhunter agency</option>}
                  </select>
                </label>
                <label className="field"><span>Agency name (agency submissions)</span><input name="agencyName" placeholder="e.g. ApexTech VN" /><small>First submittal owns the candidate for 180 days; duplicates are blocked.</small></label>
                <label className="field"><span>Bench roll-off date (bench only)</span><input name="rolloffDate" type="date" /></label>
              </>
            )}
            <div className="field">
              <span>Consent & visibility</span>
              <label className="check"><input type="checkbox" name="consent" /> Candidate consented to processing (Decree 13)</label>
              {actor.podId && <label className="check"><input type="checkbox" name="exclusive" /> Exclusive to my pod (hidden from other pods)</label>}
              {actor.claims.includes("hr_exec_comp_authorized") && <label className="check"><input type="checkbox" name="confidential" /> Confidential executive (exec_band_L9)</label>}
            </div>
          </div>
          <div className="row"><Submit>Save candidate</Submit><span className="small muted">Duplicates are detected on email or phone.</span></div>
        </ActionForm>
      </div>
    </AppShell>
  );
}
