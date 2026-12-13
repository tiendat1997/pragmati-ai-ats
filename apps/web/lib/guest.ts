import "server-only";
import { blindHandle, buildBlindProfile, maskName, uid, verifyGuestToken, type GuestTokenPayload } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { HttpError, emit, repo, signingSecret } from "./server";
import { castVote, reviewRound } from "./workflow";

/**
 * Loads the shortlist behind a guest review token (seat-less; never 403).
 * Every candidate payload is produced by the server-side blind redactor — the browser never
 * receives a legal name, contact, URL or NDA client name (no CSS blur anywhere).
 */
export async function loadGuestShortlist(token: string) {
  const v = verifyGuestToken(token, signingSecret());
  if (!v.ok) throw new HttpError(401, v.reason === "expired" ? "This review link has expired. Ask the recruiter for a new one." : "This review link is not valid.");
  const p: GuestTokenPayload = v.payload;
  const cfg = TENANTS[p.t as keyof typeof TENANTS];
  const r = await repo();
  const req = await r.getRequisition(cfg.tenantId, p.r);
  if (!req) throw new HttpError(404, "This shortlist is no longer available");
  const apps = (await r.listApplicationsByRequisition(cfg.tenantId, p.r)).filter((a) => p.c.includes(a.candidateId));
  const cands = await r.getCandidates(cfg.tenantId, apps.map((a) => a.candidateId));
  const node = cfg.adapters.approval === "guest_client" ? "client_hiring_manager" : "risk_committee";
  const aliases = cfg.ndaAliases;
  const ordered = [...apps].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const out = [];
  for (const [i, a] of ordered.entries()) {
    const c = cands.find((x) => x.candidateId === a.candidateId)!;
    const e = a.evaluationId ? await r.getEvaluation(cfg.tenantId, a.evaluationId) : null;
    const votes = (await r.listVotes(cfg.tenantId, a.applicationId)).filter((x) => x.node === node && (x.round ?? 1) === reviewRound(a));
    const handle = cfg.features.blindCvRedactor ? blindHandle(p.r, i) : maskName(c.fullName, c.candidateId);
    const blind = buildBlindProfile(c, { handle, ndaAliases: aliases });
    // Evidence snippets go through the same redactor (they were PII-scrubbed pre-LLM, but not NDA-aliased).
    const matched = (e?.matched ?? []).map((m) => ({ skill: m.skill, page: m.page, snippet: buildBlindProfile({ ...c, pages: [{ page: m.page, text: m.snippet }] }, { handle, ndaAliases: aliases }).pages[0].text }));
    const safe = blind.residualPiiScan === "PASS";
    const days = c.supply?.type === "internal_bench" && c.supply.rolloffDate ? Math.ceil((new Date(c.supply.rolloffDate).getTime() - Date.now()) / 86400000) : null;
    out.push({
      applicationId: a.applicationId,
      handle,
      headline: blind.headline,
      yearsExperience: c.yearsExperience,
      skills: blind.skills,
      score: a.score ?? null,
      band: a.band ?? null,
      matched,
      missing: e?.missing ?? [],
      stage: a.stage,
      decision: votes[0] ? { decision: votes[0].decision, at: votes[0].at } : null,
      hold: a.clientHold ?? null,
      // Client-facing quality signals (never agency names or other pods).
      codility: cfg.features.qualitySignals && c.quality?.codility ? { score: c.quality.codility.score, pass: c.quality.codility.pass } : null,
      english: cfg.features.qualitySignals ? c.quality?.english ?? null : null,
      availability: cfg.features.benchSupply ? (days != null ? (days > 0 ? `Bench · ready in ${days}d` : "Bench · available now") : "Available") : null,
      // Blind CV (withheld entirely if the residual scan fails — fail closed).
      pages: safe ? blind.pages : [],
      redaction: { tokensMasked: blind.tokensMasked, scan: blind.residualPiiScan, pagesVerified: blind.pagesVerified },
    });
  }
  const pod = cfg.pods?.find((x) => x.podId === req.podId);
  return {
    payload: p,
    cfg,
    node,
    requisition: { requisitionId: req.requisitionId, title: req.title, podLabel: pod?.label ?? null, location: req.location, minYears: req.minYears, skills: req.skills.map((x) => x.skill) },
    candidates: out,
  };
}

/** Guest decision: approve / pass (vote) or hold (no vote) — all captured back into the pool as notes. */
export async function guestDecide(token: string, input: { applicationId: string; decision: "approved" | "rejected" | "hold"; comment?: string }) {
  const data = await loadGuestShortlist(token);
  const cand = data.candidates.find((c) => c.applicationId === input.applicationId);
  if (!cand) throw new HttpError(400, "Candidate is not on this shortlist");
  const comment = (input.comment ?? "").trim().slice(0, 500);
  const blindTenant = data.cfg.features.blindCvRedactor;
  if (input.decision === "rejected" && blindTenant && comment.length < 5) throw new HttpError(422, "Add a one-line technical reason for passing — it helps the delivery pod.");
  const r = await repo();
  const app = await r.getApplication(data.cfg.tenantId, input.applicationId);
  if (!app) throw new HttpError(404, "Candidate not found");
  const reviewer = data.cfg.terminology.reviewerRole;
  if (input.decision === "hold") {
    if (app.stage !== "in_review") throw new HttpError(409, "This candidate is no longer awaiting review.");
    await r.updateApplication(data.cfg.tenantId, app.applicationId, { clientHold: { at: new Date().toISOString(), comment: comment || null } });
    await r.audit({ tenantId: data.cfg.tenantId, actorId: `guest:${data.payload.jti}`, role: "external_guest", action: "GUEST_HOLD", target: app.candidateId, detail: `app=${app.applicationId}` });
    await emit(r, data.cfg.tenantId, "guest_hold", { application_id: app.applicationId }, { actorRole: "external_guest", surface: "guest_portal", metric: "approval_cycle" });
  } else {
    const voterRole = data.node === "client_hiring_manager" ? "external_guest" : "risk_committee";
    await castVote(r, data.cfg, { actorId: `guest:${data.payload.jti}`, role: voterRole }, app.applicationId, data.node, input.decision, comment || undefined);
  }
  const label = input.decision === "approved" ? (blindTenant ? "Requested interview" : "Approved") : input.decision === "hold" ? "Hold / keep in pool" : blindTenant ? "Passed" : "Declined";
  await r.addNote({ noteId: uid("note"), tenantId: data.cfg.tenantId, candidateId: app.candidateId, podId: app.podId ?? null, authorId: `guest:${data.payload.jti}`, authorName: `${reviewer} (review link)`, body: `${label} — ${data.requisition.title}${comment ? `: ${comment}` : ""}`, createdAt: new Date().toISOString() });
  return { label };
}
