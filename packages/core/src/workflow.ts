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

// ------------------------------------------------------------------------------------------
// Blind multi-pod locking (Clean Data Room v2 §5.1). Derived from the candidate's applications
// across ALL pods; the viewer only ever learns "another delivery pod", never which one.
export type PodLockStatus = "AVAILABLE" | "SOFT_LOCKED" | "HARD_LOCKED" | "PLACED";

export interface PodLock {
  status: PodLockStatus;
  /** True when the lock is held by an application outside the viewer's pod. */
  elsewhere: boolean;
  message: string | null;
}

export function podLockFor(apps: { stage: string; podId?: string | null }[], viewerPodId: string | null | undefined, availability?: string): PodLock {
  const other = (a: { podId?: string | null }) => !viewerPodId || a.podId !== viewerPodId;
  const placed = availability === "placed" || apps.some((a) => a.stage === "hired");
  if (placed) {
    const elsewhere = apps.filter((a) => a.stage === "hired").every(other);
    return { status: "PLACED", elsewhere, message: elsewhere ? "Placed by another delivery pod — new submittals are blocked." : "Placed by your pod." };
  }
  const hard = apps.filter((a) => a.stage === "offer");
  if (hard.length) {
    const elsewhere = hard.some(other);
    return { status: "HARD_LOCKED", elsewhere, message: elsewhere ? "Hard-locked: offer accepted in another delivery pod. Submittal blocked." : "Hard-locked by your pod's offer." };
  }
  const soft = apps.filter((a) => a.stage === "in_review");
  if (soft.length) {
    const elsewhere = soft.some(other);
    return { status: "SOFT_LOCKED", elsewhere, message: elsewhere ? "Soft-locked: interviewing in another delivery pod (review window 48h). Client identity hidden per NDA." : "Soft-locked: in client review in your pod." };
  }
  return { status: "AVAILABLE", elsewhere: false, message: null };
}

/** Quality gate: shortlisting a candidate who failed the coding assessment needs a justification. */
export function qualityGate(quality: { codility?: { pass: boolean; score: number; at: string } | null } | undefined, note: string | null | undefined): string | null {
  if (quality?.codility && !quality.codility.pass && (note ?? "").trim().length < 20) {
    return `Quality gate: this candidate failed Codility (${quality.codility.score}/100). Add a ≥ 20-character justification (e.g. re-test booked) before shortlisting.`;
  }
  return null;
}

/** Budget band guardrail (Carbon Bank: block offers > 15% over the PeopleCore budget). */
export function budgetCheck(salary: number | null | undefined, budget: number | null | undefined, capPct: number | null | undefined): string | null {
  if (!salary || !budget || capPct == null) return null;
  const ceiling = Math.round(budget * (1 + capPct / 100));
  if (salary > ceiling) {
    const pct = Math.round(((salary - budget) / budget) * 1000) / 10;
    return `Budget guardrail: ${fmtVnd(salary)} is ${pct}% over the approved budget of ${fmtVnd(budget)} (limit +${capPct}% = ${fmtVnd(ceiling)}). Lower the offer or raise the budget in PeopleCore first.`;
  }
  return null;
}

export function fmtVnd(n: number): string {
  return `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")} ₫`;
}

/** Is `at` inside an "HH:MM-HH:MM" window in Indochina Time (UTC+7)? */
export function inIctWindow(at: Date, window: string | undefined): boolean {
  if (!window) return false;
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(window);
  if (!m) return false;
  const ict = (at.getUTCHours() * 60 + at.getUTCMinutes() + 7 * 60) % 1440;
  const a = +m[1] * 60 + +m[2];
  const b = +m[3] * 60 + +m[4];
  return a <= b ? ict >= a && ict < b : ict >= a || ict < b;
}
