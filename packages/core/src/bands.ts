/**
 * SHARED CORE — governed confidence bands (DOC-3.3 §4.1).
 * Thresholds are tenant-configurable because the data room contains two conflicting
 * specs (DOC-3.3: 0.80/0.55/0.30 vs GOV-AI-SAFE-5.5: 0.75/0.45). We default to DOC-3.3
 * and expose the knob instead of forking logic. Auto-rejection is never permitted.
 */
import type { BandThresholds } from "./config.ts";
import type { ConfidenceBand } from "./types.ts";

export const DEFAULT_BANDS: BandThresholds = { A: 0.8, B: 0.55, C: 0.3 };

export const BAND_META: Record<ConfidenceBand, { label: string; color: string; action: string; hitl: string }> = {
  A: {
    label: "Strong Criteria Match",
    color: "#059669",
    action: "Auto-tagged to Priority Shortlist queue",
    hitl: "Recruiter confirms inclusion before external sharing",
  },
  B: {
    label: "Partial Match — Verify Gaps",
    color: "#D97706",
    action: "Kept in active review pool with gaps highlighted",
    hitl: "Recruiter must inspect flagged skill gaps",
  },
  C: {
    label: "Low Alignment — Hold",
    color: "#475569",
    action: "Deprioritised in sort order only (auto-reject prohibited)",
    hitl: "Human must log a reason code before any rejection",
  },
  D: {
    label: "Manual Review Required",
    color: "#DC2626",
    action: "AI ranking bypassed — routed to raw CV viewer",
    hitl: "Mandatory manual screening",
  },
};

export function toBand(score: number, t: BandThresholds = DEFAULT_BANDS, forceManual = false): ConfidenceBand {
  if (forceManual || Number.isNaN(score)) return "D";
  if (score >= t.A) return "A";
  if (score >= t.B) return "B";
  if (score >= t.C) return "C";
  return "D";
}
