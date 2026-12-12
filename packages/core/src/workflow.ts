/**
 * SHARED CORE — application pipeline state machine. One machine for every tenant;
 * stage LABELS come from tenant config ("Client review" vs "Matrix approval", "Placed" vs "Hired").
 */
import type { ConfidenceBand } from "./types.ts";

export const STAGES = ["sourced", "screening", "shortlisted", "in_review", "offer", "hired", "rejected", "withdrawn"] as const;
export type Stage = (typeof STAGES)[number];
export const ACTIVE_STAGES: Stage[] = ["sourced", "screening", "shortlisted", "in_review", "offer"];

export const DEFAULT_STAGE_LABELS: Record<Stage, string> = {
  sourced: "Sourced",
  screening: "Screening",
  shortlisted: "Shortlisted",
  in_review: "In review",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

const TRANSITIONS: Record<Stage, Stage[]> = {
  sourced: ["screening", "shortlisted", "rejected", "withdrawn"],
  screening: ["shortlisted", "rejected", "withdrawn"],
  shortlisted: ["in_review", "screening", "rejected", "withdrawn"],
  in_review: ["offer", "shortlisted", "rejected", "withdrawn"],
  offer: ["hired", "in_review", "rejected", "withdrawn"],
  hired: [],
  rejected: ["screening"],
  withdrawn: ["screening"],
};

export const REJECTION_REASONS = {
  skills_gap: "Missing required skills",
  experience: "Insufficient experience",
  compensation: "Compensation mismatch",
  candidate_declined: "Candidate declined",
  position_filled: "Position filled",
  failed_interview: "Did not pass interview",
  other: "Other (explain)",
} as const;
export type RejectionReason = keyof typeof REJECTION_REASONS;

export interface TransitionInput {
  from: Stage;
  to: Stage;
  band?: ConfidenceBand | null;
  reasonCode?: string | null;
  note?: string | null;
  approvalAuthorized?: boolean;
  /** Moving to "hired" is only allowed by the hand-off flow (system), never by a drag. */
  bySystem?: boolean;
}

export type TransitionCheck = { ok: true } | { ok: false; error: string };

export function allowedTransitions(from: Stage): Stage[] {
  return TRANSITIONS[from];
}

export function checkTransition(t: TransitionInput): TransitionCheck {
  if (t.from === t.to) return { ok: false, error: "Already in that stage." };
  if (!TRANSITIONS[t.from].includes(t.to)) return { ok: false, error: `Cannot move from ${t.from} to ${t.to}.` };
  const note = (t.note ?? "").trim();
  if (t.to === "rejected") {
    if (!t.reasonCode || !(t.reasonCode in REJECTION_REASONS)) return { ok: false, error: "Choose a rejection reason (AI never rejects; a human records why)." };
    if (t.reasonCode === "other" && note.length < 20) return { ok: false, error: "Explain the rejection in at least 20 characters." };
  }
  if (t.to === "shortlisted" && (t.band === "C" || t.band === "D") && note.length < 20) {
    return { ok: false, error: `Overriding a Band ${t.band} AI score needs a justification of at least 20 characters.` };
  }
  if (t.to === "offer" && !t.approvalAuthorized) return { ok: false, error: "The approval policy is not satisfied yet." };
  if (t.to === "hired" && !t.bySystem) return { ok: false, error: "Hiring completes through the offer hand-off, not by moving the card." };
  return { ok: true };
}
