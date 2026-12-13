"use client";
import { useState } from "react";
import { REJECTION_REASONS } from "@pragmati/core/client";
import { createOfferAction, moveStageAction, shareShortlistAction } from "@/app/actions";
import { ActionForm, Submit } from "./ui";

/** Move a card to another stage. Rejection needs a reason; Band C/D shortlist needs a justification. */
export function StageMover({ applicationId, requisitionId, options, band, codilityFailed, salary }: { applicationId: string; requisitionId: string; options: { value: string; label: string }[]; band?: string | null; codilityFailed?: boolean; salary?: { budget?: number | null; capPct?: number | null } | null }) {
  const [to, setTo] = useState("");
  if (!options.length) return null;
  const needsJustification = to === "shortlisted" && (band === "C" || band === "D" || codilityFailed);
  return (
    <details>
      <summary>Move…</summary>
      <ActionForm action={moveStageAction} resetOnSuccess>
        <input type="hidden" name="applicationId" value={applicationId} />
        <input type="hidden" name="requisitionId" value={requisitionId} />
        <select className="input" name="to" value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="" disabled>Move to…</option>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {to === "rejected" && (
          <select className="input" name="reasonCode" required defaultValue="">
            <option value="" disabled>Reason (required)…</option>
            {Object.entries(REJECTION_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}
        {to === "shortlisted" && codilityFailed && <div className="flash bad" style={{ margin: 0 }}>Quality gate: failed Codility — do not pitch without a re-test. Justify below.</div>}
        {(to === "rejected" || needsJustification || to === "withdrawn") && (
          <textarea className="input" name="note" rows={2} placeholder={needsJustification ? (codilityFailed ? "Why shortlist despite the failed Codility? (≥ 20 characters)" : `Why advance a Band ${band} candidate? (≥ 20 characters)`) : "Note (required for 'Other', ≥ 20 characters)"} />
        )}
        {to === "in_review" && salary && (
          <label className="field">
            <span>Proposed monthly salary (VND) — approvers sign off this figure</span>
            <input name="proposedSalary" inputMode="numeric" placeholder="e.g. 45000000" />
            {salary.budget ? <small>Budget {salary.budget.toLocaleString("vi-VN")} ₫ · offers above +{salary.capPct}% are blocked</small> : null}
          </label>
        )}
        <Submit className="btn sm primary">Move</Submit>
      </ActionForm>
    </details>
  );
}

/** Share the selected shortlisted candidates through a seat-less, time-boxed review link. */
export function ShareForm({ requisitionId, candidates, audience, ttlHours }: { requisitionId: string; candidates: { applicationId: string; name: string }[]; audience: string; ttlHours: number }) {
  if (!candidates.length) return null;
  return (
    <ActionForm action={shareShortlistAction} className="kcard">
      <strong className="small">Share for {audience === "client_hiring_manager" ? "client" : "risk reviewer"} review</strong>
      <input type="hidden" name="requisitionId" value={requisitionId} />
      {candidates.map((c) => (
        <label key={c.applicationId} className="check">
          <input type="checkbox" name="applicationId" value={c.applicationId} defaultChecked /> {c.name}
        </label>
      ))}
      <Submit className="btn sm primary">Create review link</Submit>
      <span className="small muted">No login needed · names & compensation masked · {ttlHours}h expiry</span>
    </ActionForm>
  );
}

export function OfferForm({ applicationId, requisitionId, requiresNationalId, requiresBranch, branches, defaultBranch, cta, salary }: { applicationId: string; requisitionId: string; requiresNationalId: boolean; requiresBranch: boolean; branches: { code: string; name: string }[]; defaultBranch?: string; cta: string; salary?: { approved?: number | null; budget?: number | null; capPct?: number | null } | null }) {
  const in14 = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  return (
    <details open>
      <summary>Make offer & hand off</summary>
      <ActionForm action={createOfferAction}>
        <input type="hidden" name="applicationId" value={applicationId} />
        <input type="hidden" name="requisitionId" value={requisitionId} />
        <label className="field"><span>Start date</span><input type="date" name="startDate" defaultValue={in14} required /></label>
        {salary && (
          <label className="field">
            <span>Monthly salary (VND)</span>
            <input name="salary" inputMode="numeric" defaultValue={salary.approved ?? ""} />
            <small>{salary.approved ? `Approved by the matrix: ${salary.approved.toLocaleString("vi-VN")} ₫. Changing it freezes the offer and re-opens approval.` : "No salary was approved yet."}{salary.budget ? ` Budget ${salary.budget.toLocaleString("vi-VN")} ₫ (+${salary.capPct}% max).` : ""}</small>
          </label>
        )}
        {requiresNationalId && (
          <label className="field"><span>National ID (CCCD, 12 digits)</span><input name="nationalId" inputMode="numeric" autoComplete="off" required /><small>Sent only to PeopleCore; masked everywhere else.</small></label>
        )}
        {requiresBranch && (
          <label className="field">
            <span>Branch</span>
            <select name="branchCode" defaultValue={defaultBranch ?? ""} required>
              <option value="" disabled>Choose…</option>
              {branches.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </label>
        )}
        <Submit className="btn sm primary">{cta}</Submit>
      </ActionForm>
    </details>
  );
}
