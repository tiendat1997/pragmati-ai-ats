import "server-only";
import { maskName, verifyGuestToken, type GuestTokenPayload } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { HttpError, repo, signingSecret } from "./server";
import { reviewRound } from "./workflow";

/** Loads the anonymised shortlist behind a guest review token (seat-less; never 403). */
export async function loadGuestShortlist(token: string) {
  const v = verifyGuestToken(token, signingSecret());
  if (!v.ok) throw new HttpError(401, v.reason === "expired" ? "This review link has expired. Ask the recruiter for a new one." : "This review link is not valid.");
  const p: GuestTokenPayload = v.payload;
  const cfg = TENANTS[p.t as keyof typeof TENANTS];
  const r = await repo();
  const req = await r.getRequisition(cfg.tenantId, p.r);
  if (!req) throw new HttpError(404, "Requisition no longer available");
  const apps = (await r.listApplicationsByRequisition(cfg.tenantId, p.r)).filter((a) => p.c.includes(a.candidateId));
  const cands = await r.getCandidates(cfg.tenantId, apps.map((a) => a.candidateId));
  const node = cfg.adapters.approval === "guest_client" ? "client_hiring_manager" : "risk_committee";
  const out = [];
  for (const a of apps) {
    const c = cands.find((x) => x.candidateId === a.candidateId)!;
    const e = a.evaluationId ? await r.getEvaluation(cfg.tenantId, a.evaluationId) : null;
    const votes = (await r.listVotes(cfg.tenantId, a.applicationId)).filter((x) => x.node === node && (x.round ?? 1) === reviewRound(a));
    out.push({
      applicationId: a.applicationId,
      candidateId: a.candidateId,
      displayName: maskName(c.fullName, c.candidateId),
      headline: c.headline,
      yearsExperience: c.yearsExperience,
      score: a.score ?? null,
      band: a.band ?? null,
      matched: (e?.matched ?? []).map((m) => ({ skill: m.skill, page: m.page, snippet: m.snippet })),
      missing: e?.missing ?? [],
      stage: a.stage,
      decision: votes[0] ? { decision: votes[0].decision, at: votes[0].at } : null,
    });
  }
  return {
    payload: p,
    cfg,
    node,
    requisition: { requisitionId: req.requisitionId, title: req.title, podId: req.podId, location: req.location, minYears: req.minYears, skills: req.skills.map((x) => x.skill) },
    candidates: out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
  };
}
