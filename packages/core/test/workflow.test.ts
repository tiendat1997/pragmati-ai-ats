import { describe, expect, it } from "vitest";
import {
  checkTransition,
  hashPassword,
  normalizeEmail,
  normalizePhone,
  parseBoardExport,
  parseCsv,
  passwordProblems,
  signSession,
  textToPages,
  verifyPassword,
  verifySession,
  can,
} from "../src/index.ts";

describe("pipeline state machine", () => {
  it("allows the happy path and blocks skips", () => {
    expect(checkTransition({ from: "sourced", to: "screening" }).ok).toBe(true);
    expect(checkTransition({ from: "screening", to: "offer" }).ok).toBe(false);
    expect(checkTransition({ from: "in_review", to: "offer", approvalAuthorized: false }).ok).toBe(false);
    expect(checkTransition({ from: "in_review", to: "offer", approvalAuthorized: true }).ok).toBe(true);
  });
  it("never lets a human drag a card to hired — only the hand-off does", () => {
    expect(checkTransition({ from: "offer", to: "hired" }).ok).toBe(false);
    expect(checkTransition({ from: "offer", to: "hired", bySystem: true }).ok).toBe(true);
  });
  it("requires a reason to reject and a justification to override Band C/D", () => {
    expect(checkTransition({ from: "screening", to: "rejected" }).ok).toBe(false);
    expect(checkTransition({ from: "screening", to: "rejected", reasonCode: "skills_gap" }).ok).toBe(true);
    expect(checkTransition({ from: "screening", to: "rejected", reasonCode: "other", note: "short" }).ok).toBe(false);
    expect(checkTransition({ from: "screening", to: "shortlisted", band: "C" }).ok).toBe(false);
    expect(checkTransition({ from: "screening", to: "shortlisted", band: "C", note: "Strong referral from the client lead, verified" }).ok).toBe(true);
    expect(checkTransition({ from: "screening", to: "shortlisted", band: "A" }).ok).toBe(true);
  });
});

describe("contact normalisation (dedupe keys)", () => {
  it("normalises VN phones to E.164 and refuses guesses", () => {
    expect(normalizePhone("0903 123 456")).toBe("+84903123456");
    expect(normalizePhone("+84 903 123 456")).toBe("+84903123456");
    expect(normalizePhone("028 3829 1234")).toBe("+842838291234");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizeEmail("  Lan.Anh@Example.VN ")).toBe("lan.anh@example.vn");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
});

describe("board import parsers", () => {
  it("parses quoted multi-line CSV", () => {
    expect(parseCsv('a,b\n"x, y","line1\nline2"\n')).toEqual([["a", "b"], ["x, y", "line1\nline2"]]);
  });
  it("reads TopDev, LinkedIn and ITviec shapes and routes incomplete rows to review", () => {
    const td = parseBoardExport("topdev.csv", 'topdev_id,full_name,email,phone,skills,years_experience,cv_text\nTD-1,Lê Văn A,a@example.vn,0901111111,Go;Redis,5,"--- Page 1 ---\nGo dev"\nTD-2,,,,Java,2,x\n');
    expect(td.source).toBe("topdev");
    expect(td.rows).toHaveLength(1);
    expect(td.rows[0].skills).toEqual(["Go", "Redis"]);
    expect(td.needsReview[0].reason).toBe("missing_name_and_contact");
    const li = parseBoardExport("li.csv", "Profile URL,First Name,Last Name,Email Address,Phone Number,Headline,Skills,Summary\nhttps://x,Minh,Tran,m@example.vn,,QA Lead,Playwright,Summary\n");
    expect(li.source).toBe("linkedin");
    expect(li.rows[0].fullName).toBe("Minh Tran");
    const it2 = parseBoardExport("itviec.json", JSON.stringify({ candidates: [{ itviec_id: "ITV-1", ho_ten: "Phạm B", so_dien_thoai: "0912 000 111", ky_nang: ["KYC"], kinh_nghiem_nam: 3, cv_text: "..." }] }));
    expect(it2.source).toBe("itviec");
    expect(it2.rows[0].phone).toBe("0912 000 111");
  });
  it("splits CV text into pages without truncation", () => {
    const pages = textToPages("--- Trang 1 / Page 1 ---\nA\n--- Trang 2 / Page 2 ---\nB");
    expect(pages.map((p) => p.text)).toEqual(["A", "B"]);
    const long = textToPages("x".repeat(9000));
    expect(long.reduce((s, p) => s + p.text.length, 0)).toBe(9000);
  });
});

describe("authentication", () => {
  it("hashes with scrypt and verifies", () => {
    const h = hashPassword("Correct-horse-9");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("Correct-horse-9", h)).toBe(true);
    expect(verifyPassword("wrong-horse-9", h)).toBe(false);
  });
  it("enforces a password policy", () => {
    expect(passwordProblems("short1")).not.toBeNull();
    expect(passwordProblems("onlyletterslong")).not.toBeNull();
    expect(passwordProblems("Letters-and-1")).toBeNull();
  });
  it("signs sessions, rejects tampering and expiry", () => {
    const t = signSession({ uid: "u1", sv: 1, exp: Date.now() + 1000 }, "s");
    expect(verifySession(t, "s")?.uid).toBe("u1");
    expect(verifySession(t, "other")).toBeNull();
    expect(verifySession("X" + t.slice(1), "s")).toBeNull();
    expect(verifySession(signSession({ uid: "u1", sv: 1, exp: Date.now() - 1 }, "s"), "s")).toBeNull();
  });
  it("applies the role matrix", () => {
    expect(can("recruiter", "pipeline.move")).toBe(true);
    expect(can("branch_manager", "pipeline.move")).toBe(false);
    expect(can("branch_manager", "approval.vote")).toBe(true);
    expect(can("platform_admin", "candidate.view")).toBe(false);
    expect(can("hr_exec", "requisition.manage")).toBe(false);
  });
});
