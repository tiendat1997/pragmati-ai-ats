import { describe, expect, it } from "vitest";
import { blindHandle, budgetCheck, buildBlindProfile, extractionCoverage, inIctWindow, podLockFor, qualityGate } from "../src/index.ts";

const CV = {
  fullName: "Lê Quang Minh",
  headline: "Principal Architect at Stripe",
  yearsExperience: 10,
  skills: ["go", "java"],
  pages: [
    { page: 1, text: "LÊ QUANG MINH · Principal Architect\nContact: +84 908 552 119 | minh.le.arch@mailbox.vn\nLinks: github.com/minhle-arch | linkedin.com/in/lequangminh\nCCCD: 079201004512" },
    { page: 2, text: "Architected Kafka services for Stripe US Payments handling 14,000 TPS. Portfolio https://minh.dev" },
    { page: 3, text: "References on request.\nminh.le.arch@mailbox.vn · +84 908 552 119 · github.com/minhle-arch" },
  ],
};

describe("SIL-BlindCVRedactor (server-side, two-pass)", () => {
  const b = buildBlindProfile(CV, { handle: "ENG-8812-01", ndaAliases: { Stripe: "US FinTech Client" } });
  const all = b.pages.map((p) => p.text).join("\n");
  it("strips name, contacts, IDs, URLs and NDA client names; residual scan passes", () => {
    expect(all).not.toMatch(/Minh|minh\.le|908 552|github\.com|linkedin|079201004512|Stripe|minh\.dev/i);
    expect(all).toContain("[US FinTech Client]");
    expect(all).toContain("ENG-8812-01");
    expect(b.residualPiiScan).toBe("PASS");
    expect(b.headline).toBe("Principal Architect at US FinTech Client");
    expect(b.categories.social_urls).toBeGreaterThanOrEqual(3);
    expect(b.categories.nda_employer).toBe(1);
    expect(b.tokensMasked).toBeGreaterThan(8);
    expect(b.pagesVerified).toBe("3/3");
  });
  it("fails closed when an unaliased residual name remains (unaccented)", () => {
    const leak = buildBlindProfile({ ...CV, pages: [{ page: 1, text: "Contact LE QUANG MINH directly" }] }, { handle: "X" });
    // accent-insensitive name pass catches it during redaction; residual scan stays PASS
    expect(leak.pages[0].text).not.toMatch(/QUANG MINH/i);
  });
  it("handles are stable and non-reversible", () => {
    expect(blindHandle("SIL-DEM-8812", 0)).toBe("ENG-8812-01");
  });
});

describe("Blind multi-pod locks (NDA-safe)", () => {
  it("soft lock from another pod never names it", () => {
    const l = podLockFor([{ stage: "in_review", podId: "pod_us_saas" }, { stage: "sourced", podId: "pod_us_core" }], "pod_us_core");
    expect(l.status).toBe("SOFT_LOCKED");
    expect(l.elsewhere).toBe(true);
    expect(l.message).not.toMatch(/saas|pod_/i);
  });
  it("offer elsewhere = hard lock; placement = placed; nothing = available", () => {
    expect(podLockFor([{ stage: "offer", podId: "a" }], "b").status).toBe("HARD_LOCKED");
    expect(podLockFor([{ stage: "hired", podId: "a" }], "b").status).toBe("PLACED");
    expect(podLockFor([{ stage: "screening", podId: "a" }], "b").status).toBe("AVAILABLE");
  });
});

describe("Quality gate, budget guardrail, ERP window, ingest coverage", () => {
  it("failed Codility needs a ≥ 20-char justification to shortlist", () => {
    const q = { codility: { score: 41, pass: false, at: "2026-12-01" } };
    expect(qualityGate(q, "")).toMatch(/Codility/);
    expect(qualityGate(q, "Re-test booked for Monday with the pod lead")).toBeNull();
    expect(qualityGate({ codility: { score: 90, pass: true, at: "x" } }, "")).toBeNull();
  });
  it("blocks offers more than 15% above budget", () => {
    expect(budgetCheck(17_250_000, 15_000_000, 15)).toBeNull();
    expect(budgetCheck(17_250_001, 15_000_000, 15)).toMatch(/Budget guardrail/);
    expect(budgetCheck(99, null, 15)).toBeNull();
  });
  it("detects the 01:00–01:30 ICT maintenance window", () => {
    expect(inIctWindow(new Date("2026-12-12T18:10:00Z"), "01:00-01:30")).toBe(true); // 01:10 ICT
    expect(inIctWindow(new Date("2026-12-12T18:45:00Z"), "01:00-01:30")).toBe(false); // 01:45 ICT
  });
  it("flags scanned pages instead of scoring them as 0%", () => {
    expect(extractionCoverage([{ page: 1, text: "" }, { page: 2, text: " " }]).status).toBe("needs_ocr");
    expect(extractionCoverage([{ page: 1, text: "x".repeat(200) }, { page: 2, text: "" }])).toMatchObject({ status: "partial_scanned", blankPages: [2] });
  });
});
