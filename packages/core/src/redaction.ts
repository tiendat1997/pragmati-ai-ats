/**
 * SHARED CORE — server-side blind CV generator (anti-poaching, Clean Data Room v2 §5.2).
 *
 * Pass 1 (deterministic): candidate name, contacts, national IDs, addresses, compensation,
 *   demographics, social/portfolio URLs and handles, header/footer contact zones.
 * Pass 2 (alias masking): confidential client / employer names → tenant-configured NDA aliases.
 * Then a residual-PII scan must PASS before anything is returned to a guest browser.
 *
 * Stripping happens here, on the server — never CSS blur — so "Inspect Element" reveals nothing.
 */
import { containsPII, redactPII } from "./pii.ts";
import type { CvPage } from "./types.ts";

export type BlindCategory = "legal_name" | "phone_email" | "national_id" | "address" | "social_urls" | "header_footer" | "nda_employer" | "compensation" | "demographics";

export interface BlindProfile {
  handle: string; // e.g. ENG-8812-03 — the only identifier a guest ever sees
  headline: string;
  yearsExperience: number;
  skills: string[];
  pages: CvPage[];
  tokensMasked: number;
  categories: Record<BlindCategory, number>;
  residualPiiScan: "PASS" | "FAIL";
  residualFindings: string[];
  pagesVerified: string; // "6/6"
}

const URL_RE = /\b(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com|linkedin\.com\/in|facebook\.com|x\.com|twitter\.com|behance\.net|dribbble\.com|stackoverflow\.com\/users|medium\.com\/@?)[^\s|,;)]*/gi;
const PORTFOLIO_RE = /\b(?:https?:\/\/)[^\s|,;)]+|\b[a-z0-9-]+\.(?:dev|io|me|vercel\.app|github\.io)\b/gi;
const HANDLE_RE = /(?<![\w.])@[A-Za-z0-9_]{3,30}\b/g;
const CONTACT_LINE_RE = /^.*\b(?:contact|liên hệ|links?|footer|email|phone|sđt|mobile|tel)\b.*$/gim;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Header/footer zones: on multi-page CVs the first and last line of each page usually repeat the
 * name and contacts. Such a line is dropped when it carried contact tokens and has little else.
 */
const CONTACT_TOKEN = /\[(?:PHONE|EMAIL|SOCIAL_HANDLE_REMOVED|LINK_REMOVED|NATIONAL_ID|ADDRESS)\]/;
function mostlyContact(line: string): boolean {
  if (!CONTACT_TOKEN.test(line)) return false;
  const rest = line.replace(/\[[A-Z_ /]+\]/g, "").replace(/\b(?:contact|links?|email|phone|tel|mobile|sđt|liên hệ)\b/gi, "").replace(/[^\p{L}\p{N}]+/gu, "");
  return rest.length < 25;
}
function stripHeaderFooter(text: string): { text: string; removed: number } {
  const lines = text.split("\n");
  if (lines.length < 2) return { text, removed: 0 };
  let removed = 0;
  for (const idx of new Set([0, lines.length - 1])) {
    if (mostlyContact(lines[idx])) {
      lines[idx] = "[HEADER/FOOTER REMOVED]";
      removed++;
    }
  }
  return { text: lines.join("\n"), removed };
}

export function buildBlindProfile(
  input: { fullName: string; headline: string; yearsExperience: number; skills?: string[]; pages: CvPage[] },
  opts: { handle: string; ndaAliases?: Record<string, string> },
): BlindProfile {
  const cats: Record<BlindCategory, number> = { legal_name: 0, phone_email: 0, national_id: 0, address: 0, social_urls: 0, header_footer: 0, nda_employer: 0, compensation: 0, demographics: 0 };
  const aliases = Object.entries(opts.ndaAliases ?? {}).sort((a, b) => b[0].length - a[0].length);

  const pages = input.pages.map((p) => {
    // Pass 1a — social / portfolio URLs and @handles (before generic PII so URLs aren't half-masked)
    let t = p.text.replace(URL_RE, () => (cats.social_urls++, "[SOCIAL_HANDLE_REMOVED]"));
    t = t.replace(PORTFOLIO_RE, () => (cats.social_urls++, "[LINK_REMOVED]"));
    t = t.replace(HANDLE_RE, () => (cats.social_urls++, "[SOCIAL_HANDLE_REMOVED]"));
    // Pass 1b — deterministic PII gateway (shared with pre-LLM redaction)
    const r = redactPII(t, { names: [input.fullName] });
    for (const f of r.findings) {
      if (f.type === "name") cats.legal_name += f.count;
      else if (f.type === "phone" || f.type === "email") cats.phone_email += f.count;
      else if (f.type === "cccd" || f.type === "tax_id" || f.type === "bank_account") cats.national_id += f.count;
      else if (f.type === "address") cats.address += f.count;
      else if (f.type === "compensation") cats.compensation += f.count;
      else cats.demographics += f.count;
    }
    t = r.text;
    // Pass 1c — header / footer zones that carried contacts
    const hf = stripHeaderFooter(t);
    t = hf.text;
    cats.header_footer += hf.removed;
    t = t.replace(CONTACT_LINE_RE, (line) => (mostlyContact(line) ? (cats.header_footer++, "[CONTACT LINE REMOVED]") : line));
    // Pass 2 — NDA client / employer aliases
    for (const [real, alias] of aliases) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(real)}(?![\\p{L}\\p{N}])`, "giu");
      t = t.replace(re, () => (cats.nda_employer++, `[${alias}]`));
    }
    // Pre-LLM snippets may carry (possibly ellipsised) name placeholders — normalise them to the handle.
    t = t.replace(/\[CANDIDATE_NAME\]|…?[A-Z_]*_NAME\]|\[CANDIDATE_[A-Z]*…/g, opts.handle);
    return { page: p.page, text: t };
  });

  // Residual scan: no contact patterns, no URLs, no legal name (any case / unaccented), no alias source names.
  const residual: string[] = [];
  const all = pages.map((p) => p.text).join("\n");
  if (containsPII(all)) residual.push("contact_pattern");
  if (new RegExp(URL_RE.source, "i").test(all)) residual.push("social_url");
  const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
  if (input.fullName.trim().length > 3 && plain(all).includes(plain(input.fullName))) residual.push("legal_name");
  for (const [real] of aliases) if (plain(all).includes(plain(real))) residual.push(`nda:${real}`);

  const headline = aliases.reduce((h, [real, alias]) => h.replace(new RegExp(escapeRe(real), "gi"), alias), input.headline);
  return {
    handle: opts.handle,
    headline,
    yearsExperience: input.yearsExperience,
    skills: input.skills ?? [],
    pages,
    tokensMasked: Object.values(cats).reduce((a, b) => a + b, 0),
    categories: cats,
    residualPiiScan: residual.length ? "FAIL" : "PASS",
    residualFindings: residual,
    pagesVerified: `${input.pages.filter((p) => p.text.trim()).length}/${input.pages.length}`,
  };
}

/** Stable, non-reversible guest handle: ENG-<req suffix>-<nn>. */
export function blindHandle(requisitionId: string, index: number): string {
  return `ENG-${requisitionId.replace(/\D/g, "").slice(-4) || "0000"}-${String(index + 1).padStart(2, "0")}`;
}
