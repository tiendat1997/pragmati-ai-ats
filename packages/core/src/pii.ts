/**
 * SHARED CORE — Guardrail #1: deterministic pre-LLM PII redaction (Decree 13 / SBV / GDPR).
 * Runs before ANY text leaves the tenant boundary (LLM call, vector index, telemetry).
 * Deterministic regex by design: auditable, zero cost, zero latency budget impact.
 */

export type PiiType =
  | "name"
  | "cccd" // Vietnam 12-digit citizen ID
  | "phone"
  | "email"
  | "address"
  | "dob"
  | "bank_account"
  | "compensation"
  | "health_record"
  | "tax_id"
  | "demographic";

export interface PiiFinding {
  type: PiiType;
  count: number;
}

export interface RedactionResult {
  text: string;
  findings: PiiFinding[];
  totalRedactions: number;
}

const RULES: { type: PiiType; re: RegExp; label: string }[] = [
  // Health / PHI appendix: drop the whole line (never indexed).
  { type: "health_record", re: /^.*\b(?:health check(?:up)?|medical record|lab result|khám sức khỏe|bệnh viện)\b.*$/gim, label: "[PHI_REMOVED]" },
  { type: "tax_id", re: /(?<![\p{L}\p{N}])(?:MST|Mã số thuế|Tax ID|TIN)\s*[:#]?\s*\d{10,13}\b/giu, label: "[TAX_ID]" },
  { type: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, label: "[EMAIL]" },
  { type: "cccd", re: /\b(?:CCCD|CMND|Citizen ID|National ID)\s*[:#]?\s*\d{9,12}\b|\b0\d{11}\b/gi, label: "[NATIONAL_ID]" },
  { type: "phone", re: /(?:\+84|\b0)(?:[\s.-]?\d){9}\b/g, label: "[PHONE]" },
  { type: "bank_account", re: /\b(?:bank account|account no\.?|số tài khoản|STK)\s*[:#]?\s*\d{8,16}\b/gi, label: "[BANK_ACCOUNT]" },
  // Protected demographics are masked so they can never influence scoring (bias guardrail).
  { type: "demographic", re: /(?<![\p{L}\p{N}])(?:Marital status|Tình trạng hôn nhân|Religion|Tôn giáo|Hometown|Quê quán|Gender|Giới tính|Age|Tuổi)\s*:\s*[^\n|]+/giu, label: "[PROTECTED_ATTRIBUTE]" },
  { type: "dob", re: /(?<![\p{L}\p{N}])(?:DOB|Date of birth|Ngày sinh)\s*[:#]?\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/giu, label: "[DOB]" },
  { type: "address", re: /(?<![\p{L}\p{N}])(?:Address|Địa chỉ|Home)\s*:\s*[^\n|]+/giu, label: "[ADDRESS]" },
  {
    type: "compensation",
    re: /(?<![\p{L}\p{N}])(?:current salary|expected salary|salary|lương(?: hiện tại| mong muốn)?)\s*[:#]?\s*(?:VND|USD|\$)?\s*[\d.,]+\s*(?:triệu|million|tr|M|k|K)?(?:\s*(?:VND|USD))?(?:\s*\/\s*(?:month|mo|tháng|year))?/giu,
    label: "[COMPENSATION]",
  },
];

const deaccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function redactPII(input: string, opts: { names?: string[] } = {}): RedactionResult {
  let text = input;
  const counts = new Map<PiiType, number>();
  // The candidate's own name (accented and unaccented forms, any case).
  for (const n of opts.names ?? []) {
    for (const form of new Set([n, deaccent(n)])) {
      if (form.trim().length < 3) continue;
      const re = new RegExp(escapeRe(form).replace(/\s+/g, "\\s+"), "giu");
      text = text.replace(re, () => {
        counts.set("name", (counts.get("name") ?? 0) + 1);
        return "[CANDIDATE_NAME]";
      });
    }
  }
  for (const rule of RULES) {
    text = text.replace(rule.re, () => {
      counts.set(rule.type, (counts.get(rule.type) ?? 0) + 1);
      return rule.label;
    });
  }
  const findings = [...counts.entries()].map(([type, count]) => ({ type, count }));
  return { text, findings, totalRedactions: findings.reduce((s, f) => s + f.count, 0) };
}

/** Display masking for guest / non-HR reviewers: "Nguyễn Thị Lan" → "Candidate N.T.L." */
export function maskName(fullName: string, candidateId: string): string {
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0]?.toUpperCase() + ".")
    .join("");
  return `Candidate ${initials} (${candidateId.slice(-4)})`;
}

/** True if a string still contains anything that looks like PII. Used by tests and telemetry allowlist. */
export function containsPII(s: string): boolean {
  return RULES.filter((r) => r.type !== "health_record" && r.type !== "address").some((r) => {
    r.re.lastIndex = 0;
    const hit = r.re.test(s);
    r.re.lastIndex = 0;
    return hit;
  });
}
