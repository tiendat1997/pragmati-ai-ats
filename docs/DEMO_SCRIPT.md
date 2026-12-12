# 15-minute showcase script (target 13:30–14:00)

> **Before going on stage:**
> 1. Sign in as `fde@pragmati.example.vn`, then open **AI & controls → Reset pilot data**. This signs everyone out.
> 2. Open three browser profiles (or windows):
>    - A: Khanh (Carbon Bank recruiter)
>    - B: an approver
>    - C: An (Silico US Core recruiter)
> 3. Keep a private window ready for the client link.
>
> Password for all accounts: `Pragmati@2026`.

## 0:00–2:30 · Problem and business case (slides)
- **SCR hook:** both pilots are blocked by the same five defects (SRS §0). One core fixes them for both.
- **The tension:**
  - Pragmati: ≥ 65% margin and no forks.
  - Silico: speed and brand fit.
  - Carbon Bank: SBV-grade control.
- **Impact equations and the ask:** a 10-week dual pilot, with the Silico pod starting two weeks ahead.

## 2:30–9:00 · Live: real staff, real workflow

### Silico (window C, An Nguyen · US FinTech Core pod)
1. **Pod isolation.** *Requisitions* shows only US Core demand. `SIL-DEM-8812` was created by the Bench ERP API, with no HCM involved.
2. **AI screening.** Open the *AI screening* tab and click **Screen**:
   - The 202 is acknowledged in milliseconds and results stream in.
   - 40 CVs are ranked; only the top 10 go to the LLM.
   - The batch costs about $0.009, against $4.12 per run before.
   - Then show the evidence cards:
     - Đặng Minh Quân: evidence cited from CV page 5. The old 4,096-character limit used to cut this off.
     - Lý Hải Nam: prompt injection neutralised.
     - Tạ Quang Vinh: the LLM invented a skill, so its answer was rejected.
3. **Shortlist and share.** On the *Pipeline* tab:
   - Move Phan Đức Thịnh to **Shortlisted**.
   - Try moving a Band C candidate without a justification. It is blocked.
   - Click **Create review link** and open the link in the private window: no login, a masked name, a 72-hour expiry.
   - Click **Approve for interview**.
4. **Placement.** Back on the board, the card is now in *Client approved*.
   - Click **Place on Bench ERP**. The signed webhook is delivered and the card moves to **Placed**.
   - In the *Talent pool* the candidate shows *placed*, and any other pod's pipeline for them is withdrawn.
5. **Telemetry.** Open **⚙ Inspector** to see live JSON events and the hash-chained audit log, with no personal data in them.

### Carbon Bank (window A, Khanh Bui)
6. **Screening.** Open `CB-REQ-2026-0157`, then **AI screening**. Võ Quốc Bảo's Basel III evidence is cited from page 3.
7. **Send for approval.** Move Bảo to **Shortlisted**, then **Send to Matrix approval**.
8. **Approvals.** In window B, sign in as `branch.d1@…` and open **My approvals**:
   - The identity is masked and the evidence is cited. Approve.
   - Sign in as `risk.committee@…` and approve. Both approvals in parallel move the card to **Offer**.
9. **Payroll lock.** Sign in as Thao Vu (talent admin), open **AI & controls**, and turn the **VN-PaySync payroll lock** ON.
10. **Make the offer.** Back in window A, make the offer:
    - A wrong CCCD (`12345`) is rejected by PeopleCore.
    - A valid one (`079200001111`) is accepted but **Held** by the lock.
    - Turn the lock OFF and the held hand-off is delivered automatically. The card moves to **Hired**.

## 9:00–13:00 · Architecture, shared core, validation
- **Shared core:** the bars show 66.7% for the platform, 73.6% for Carbon Bank and 74.4% for Silico.
  - The manifest is enforced by a test.
  - Client #3 needs one config file plus at most an adapter.
- **Sign-in and roles:**
  - Each customer administers its own users (*Users* page: invite, change role or pod, reset, deactivate).
  - Pragmati platform staff can run controls but cannot open candidate data.
- **ADRs:**
  - Async streaming with a top-K LLM re-rank.
  - Guardrails enforced in code, not prompts.
  - MongoDB Atlas.
  - Sessions and guest tokens.
- **Validation:** H1, H3, RH-1, RH-2 and H4, and what each one changed (SRS §3).
- **Impact page:** measured cost per run, cache hit rate, ack latency, zero guest 403s, and margin moving from 19.4% to about 70%.

## 13:00–15:00 · Rollout and ask
- **Phases 0–3** with go/no-go gates (SRS §13).
- **Ask:**
  - Approve Phases 0–2.
  - Name the guardrail reviewers (SH-4, SH-7).
  - Commit one platform engineer and one FDE.

## Q&A cheat sheet
- **Pragmati:** "How does this stay at a 60–75% shared core at client #10?"
  - The manifest test fails the build if any client leaves the band.
  - New clients are config plus an adapter behind an existing port.
- **Pragmati:** "What happens to margins if LLM usage spikes?"
  - Top-K plus the cache.
  - A daily budget per customer.
  - A kill-switch per customer.
- **Silico:** "Are you forcing Pragmati's workflows on us?"
  - White-label theme and Silico's own stage labels ("Client review", "Placed").
  - Demand comes from your ERP.
  - Pods stay isolated.
  - Clients sign off through a link, and placements are posted back to your ERP by webhook.
- **Carbon Bank:** "Is candidate PII protected before the LLM? What if the AI goes down mid-cycle?"
  - Redaction and the injection sandbox run before anything leaves.
  - Access rules (RBAC) are enforced at query time.
  - If the LLM is down, scoring falls back to the deterministic scorer, with a human in the loop and no 504 errors.
  - The payroll lock holds hand-offs; it doesn't fail them.
  - The audit log is hash-chained.
  - Approvers only ever see masked identities.
