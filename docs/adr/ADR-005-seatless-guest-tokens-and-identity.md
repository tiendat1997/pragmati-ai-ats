# ADR-005 — Seat-less HMAC guest tokens; server-resolved identity stub until SSO

**Status:** Accepted

## Context
Both Silico's US/EU client hiring managers and Carbon Bank's Risk Committee reviewers hit `HTTP 403 ERR_HCM_SEAT_REQUIRED` (AUD-90072), because review links required a paid `hcm_employees` seat. UXR-04 showed the two personas need the same thing.

## Decision
- **Guest review tokens:** `base64url(payload).HMAC-SHA256`, with payload `{tenant, requisition, candidate ids, pod, audience, exp, jti}`. TTL comes from tenant policy (Silico 72 h, Carbon Bank 48 h). Verified with a constant-time compare. Expired or tampered tokens get 401 with a human message. Only HITL-shortlisted candidates can be included, and the views are masked.
- **Internal identity (prototype):** the browser sends `x-tenant` + `x-persona`; the server resolves role, claims and pod from tenant config. Personas from another tenant are rejected (403). **This is not authentication.** In Phase 0 it is replaced by OIDC/SAML claims mapped to the same `Actor` shape, so no other code changes.

## Consequences
+ 0% 403 for reviewers; no licence cost per reviewer. + One mechanism serves both clients (shared core). − Bearer links can be forwarded: mitigated by short TTL, pod scope, masking, audit per view, and optional OTP in Phase 2.
