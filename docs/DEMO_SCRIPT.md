# 15-minute showcase script (target 13:30–14:00)

> Before going on stage: open `/workbench?tenant=silico` → Inspector → **Reset demo data**. Keep a private window ready for the guest link. Have the backup screen recording queued in the hidden appendix slide.

## 0:00–2:30 · Problem and business case (slides)
- SCR hook: "Both pilots are blocked by the *same* five defects." Show the CLUE table (SRS §0).
- Tension: Pragmati needs ≥ 65% margin and no forks; Silico needs speed and brand fit; Carbon Bank needs SBV-grade control.
- Impact equation (one line per client). Ask preview: a 10-week dual pilot, Silico pod first by two weeks.

## 2:30–9:00 · Live "Aha!" demo
1. **Silico, Pod US Core** (purple Silico theme). Requisition `SIL-DEM-8812`, created by the Bench ERP API (no HCM). Point at *"1 CV hidden by tier/pod policy before retrieval"*.
2. Click **Run AI screening on 40 CVs**. Call out: *HTTP 202 ack in ~5 ms; results stream; 40 ranked in about half a second; 10 LLM calls, 30 at $0; $0.009 total versus $4.12/run.*
3. Open the **#1 card (Đặng Minh Quân)**: *Parsed 6/6 pages*; evidence cites **page 5** — "this is the senior CV the old 4,096-char slice scored under 45%."
4. Band filter **B/C**: find **Lý Hải Nam** → red chip *Prompt injection neutralised*; score stays low. **Tạ Quang Vinh** → *LLM output rejected (rubric)*: the model invented a skill, so we fell back.
5. Open the **FDE Inspector → Live telemetry**: `screening_batch_completed`, `guardrail_triggered`, every event mapped to a metric. No PII in any payload.
6. **Controls:** flip **Simulate LLM outage** for *Silico only* → re-run → every CV still scored, `DETERMINISTIC_FALLBACK — PENDING HITL`, circuit OPEN. Carbon Bank's column stays green. Turn it back off.
7. Run again → **Cache hits**, $0.
8. Confirm the shortlist for 2 Band A candidates (HITL) → **Share anonymised shortlist** → open the link in a private window: no login, masked names, 72 h expiry → **Approve for interview** → *"Bench ERP notified via signed webhook (delivered, ~30 ms)"*.
9. Switch to **Carbon Bank** (Pragmati native theme, compact density): `CB-REQ-2026-0157`, run it, and show **page 3** Basel III evidence. Shortlist Võ Quốc Bảo → parallel **Branch Manager + Risk Committee** nodes → toggle **VN-PaySync lock** in the Inspector → approval now demands a justification → hand-off is **deferred** (not failed).

## 9:00–13:00 · Architecture, shared core, validation
- `/architecture`: 63.8% / 69.8% / 72.1% bars; the manifest table colour-coded by layer; "client #3 = one config file".
- ADR highlights: async + top-K (ADR-002), guardrails in code (ADR-003), Atlas plus memory degradation (ADR-004).
- Validation: H1/H3/RH-1/RH-2/H4 outcomes and what each changed (SRS §3).
- `/impact`: live measured $/run, cache hit rate, ack latency, 0 guest 403s, margin 19.4% → 70%+.

## 13:00–15:00 · Rollout and ask
- Phases 0–3 with go/no-go gates (SRS §13). Decision requested: approve Phases 0–2, name guardrail reviewers, and commit 1 platform engineer + 1 FDE.

## Q&A cheat sheet
- **Pragmati: "Does this stay shared at client #10?"** → The manifest test fails the build if any tenant leaves the 60–75% band; new clients are config plus an adapter behind an existing port. **"What if LLM usage spikes?"** → Top-K cap, cache, daily per-tenant budget, and the kill-switch; cost per run is bounded by K × ~$0.004.
- **Silico: "Are you forcing Pragmati workflows on us?"** → White-label tokens; ERP-sourced demand; pod workspaces; client sign-off through your own link; webhook into your Bench ERP. No HCM.
- **Carbon Bank: "PII before the LLM? AI down mid-cycle?"** → Redaction and the injection sandbox run before egress; RBAC before retrieval; outage → deterministic fallback with HITL, no 504; payroll lock respected; hash-chained audit export.
