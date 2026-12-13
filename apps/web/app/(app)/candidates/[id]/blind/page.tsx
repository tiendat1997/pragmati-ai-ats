import Link from "next/link";
import { notFound } from "next/navigation";
import { buildBlindProfile, can, canSeeCandidate } from "@pragmati/core";
import { AppShell } from "@/components/AppShell";
import { requireTenantUser } from "@/lib/auth";
import { emit, repo } from "@/lib/server";

export const dynamic = "force-dynamic";

const CAT_LABEL: Record<string, string> = {
  legal_name: "Legal name",
  phone_email: "Phone & email",
  national_id: "ID / tax / bank numbers",
  address: "Address",
  social_urls: "GitHub / LinkedIn / portfolio URLs",
  header_footer: "Header / footer contact lines",
  nda_employer: "NDA client / employer names",
  compensation: "Compensation",
  demographics: "Protected attributes",
};

/** SIL-BlindCVRedactor — stripping happens here on the server; the raw pane never leaves the workbench. */
export default async function BlindCvPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireTenantUser("shortlist.share");
  const { cfg, actor } = user;
  if (!cfg.features.blindCvRedactor) notFound();
  const { id } = await params;
  const r = await repo();
  const c = await r.getCandidate(cfg.tenantId, id);
  if (!c || !canSeeCandidate(actor, c)) notFound();
  const t0 = Date.now();
  const handle = `ENG-${c.candidateId.replace(/[^A-Z0-9]/gi, "").slice(-4).toUpperCase()}`;
  const blind = buildBlindProfile(c, { handle, ndaAliases: cfg.ndaAliases });
  const ms = Date.now() - t0;
  await r.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: "BLIND_CV_GENERATED", target: c.candidateId, detail: `tokens=${blind.tokensMasked} scan=${blind.residualPiiScan}` });
  await emit(r, cfg.tenantId, "blind_cv_generated", { tokens_masked: blind.tokensMasked, residual_scan: blind.residualPiiScan, ms }, { actorRole: actor.role, surface: "workbench", metric: "guardrail" });
  return (
    <AppShell user={user} active="/candidates" title="1-Click Blind CV" actions={<Link className="btn sm" href={`/candidates/${c.candidateId}`}>← Back to profile</Link>}>
      <div className="row">
        <span className={`chip ${blind.residualPiiScan === "PASS" ? "redacted" : "bad"}`}>Residual PII scan: {blind.residualPiiScan} ({blind.tokensMasked} tokens stripped)</span>
        <span className="chip">Server-side · inspect-element safe</span>
        <span className="chip">{blind.pagesVerified} pages verified</span>
        <span className="chip num">{ms} ms</span>
        {blind.residualFindings.length > 0 && <span className="chip bad">Blocked from sharing: {blind.residualFindings.join(", ")}</span>}
      </div>
      <div className="row small">
        <strong>Auto-stripped:</strong>
        {Object.entries(blind.categories).map(([k, n]) => (
          <span key={k} className={`chip ${n ? "ok" : ""}`}>{n ? "✓" : "–"} {CAT_LABEL[k]}{n ? ` (${n})` : ""}</span>
        ))}
      </div>
      <div className="two">
        <div className="card card-b stack">
          <div className="kicker">Raw extracted CV — internal only, never sent to a client</div>
          <div className="small"><strong>{c.fullName}</strong> · {c.headline}</div>
          {c.pages.map((p) => <div key={p.page} className="cvpage mono"><span className="muted">— page {p.page} —</span>{"\n"}{p.text || "(scanned page, no text)"}</div>)}
        </div>
        <div className="card card-b stack" style={{ borderColor: "var(--primary-border)" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="kicker" style={{ color: "var(--primary)" }}>{cfg.ui.brandName} blind profile (what the client sees)</span>
            <a className="btn sm" href={`/api/candidates/${c.candidateId}/blind`} download>Download (.txt)</a>
          </div>
          <div><span className="redact">{blind.handle}</span> · <strong>{blind.headline}</strong> · {blind.yearsExperience} yrs</div>
          <div className="row small">{blind.skills.map((s) => <span key={s} className="chip">{s}</span>)}</div>
          {blind.pages.map((p) => <div key={p.page} className="cvpage mono"><span className="muted">— page {p.page} —</span>{"\n"}{p.text}</div>)}
        </div>
      </div>
      {can(user.role, "shortlist.share") && (
        <div className="card card-b small">
          Guest review links always use this server-generated blind profile. To share, shortlist the engineer on a demand and use <strong>Create review link</strong> on the pipeline.
        </div>
      )}
    </AppShell>
  );
}
