import "server-only";
import type { Actor, Candidate, Evaluation } from "@pragmati/core";
import { maskName } from "@pragmati/core";

/** Roles that may see legal names. Approvers and guests always get masked identities. */
const NAME_ROLES = new Set(["recruiter", "hr_exec"]);

export interface CandidateView {
  candidateId: string;
  displayName: string;
  masked: boolean;
  headline: string;
  yearsExperience: number;
  location: string;
  source: string;
  podId?: string;
  pages: number;
  chars: number;
  confidentialityTier: string;
}

export function candidateView(c: Candidate, actor: Pick<Actor, "role">): CandidateView {
  const masked = !NAME_ROLES.has(actor.role);
  return {
    candidateId: c.candidateId,
    displayName: masked ? maskName(c.fullName, c.candidateId) : c.fullName,
    masked,
    headline: c.headline,
    yearsExperience: c.yearsExperience,
    location: c.location,
    source: c.source,
    podId: c.podId,
    pages: c.pages.length,
    chars: c.pages.reduce((s, p) => s + p.text.length, 0),
    confidentialityTier: c.confidentialityTier,
  };
}

export type EvaluationView = Evaluation & { candidate: CandidateView };

export function joinEvals(evals: Evaluation[], cands: Candidate[], actor: Pick<Actor, "role">): EvaluationView[] {
  const byId = new Map(cands.map((c) => [c.candidateId, c]));
  return evals
    .filter((e) => byId.has(e.candidateId))
    .map((e) => ({ ...e, candidate: candidateView(byId.get(e.candidateId)!, actor) }))
    .sort((a, b) => b.score - a.score);
}
