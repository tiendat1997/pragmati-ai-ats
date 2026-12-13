/**
 * SHARED CORE — unified board import (inbound adapter parsers live here, not per client).
 * Supported: ITviec JSON export, TopDev CSV, LinkedIn CSV, generic CSV, and raw CV text.
 * Rows missing a name AND both contacts go to needs_review; the batch always continues.
 */
import { normalizeEmail, normalizePhone } from "./identity.ts";
import type { CvPage } from "./types.ts";

export type BoardSource = "itviec" | "topdev" | "linkedin" | "csv";

export interface ImportRow {
  rowNumber: number;
  sourceRef: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  headline: string;
  skills: string[];
  yearsExperience: number;
  cvText: string;
}

export interface ParsedImport {
  source: BoardSource;
  rows: ImportRow[];
  needsReview: { rowNumber: number; reason: string; raw: Record<string, unknown> }[];
}

/** RFC 4180 CSV parser (quoted fields, embedded commas, quotes and newlines). */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim() !== "")) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) out.push(row);
  return out;
}

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).map((x) => x.trim()).filter(Boolean) : String(v ?? "").split(/[;,|]/).map((x) => x.trim()).filter(Boolean);
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n < 60 ? n : 0;
};

function finish(source: BoardSource, raws: { ref: string; raw: Record<string, unknown>; row: Omit<ImportRow, "rowNumber" | "sourceRef"> }[]): ParsedImport {
  const rows: ImportRow[] = [];
  const needsReview: ParsedImport["needsReview"] = [];
  raws.forEach((r, i) => {
    const rowNumber = i + 1;
    const email = normalizeEmail(r.row.email);
    const phone = normalizePhone(r.row.phone);
    if (!r.row.fullName.trim() && !email && !phone) {
      needsReview.push({ rowNumber, reason: "missing_name_and_contact", raw: r.raw });
      return;
    }
    if (!email && !phone) {
      needsReview.push({ rowNumber, reason: "missing_contact", raw: r.raw });
      return;
    }
    rows.push({ rowNumber, sourceRef: r.ref, ...r.row, email: r.row.email, phone: r.row.phone });
  });
  return { source, rows, needsReview };
}

function csvObjects(text: string): Record<string, string>[] {
  const [header, ...body] = parseCsv(text);
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export function detectSource(filename: string, text: string): BoardSource {
  const head = text.slice(0, 400).toLowerCase();
  if (filename.toLowerCase().endsWith(".json") || head.trimStart().startsWith("{")) return "itviec";
  if (head.includes("topdev_id")) return "topdev";
  if (head.includes("profile url") && head.includes("first name")) return "linkedin";
  return "csv";
}

export function parseBoardExport(filename: string, text: string): ParsedImport {
  const source = detectSource(filename, text);
  if (source === "itviec") {
    const j = JSON.parse(text) as { candidates?: Record<string, unknown>[] };
    return finish(
      source,
      (j.candidates ?? []).map((c, i) => ({
        ref: String(c.itviec_id ?? `ITV-${i + 1}`),
        raw: c,
        row: {
          fullName: String(c.ho_ten ?? c.full_name ?? "").trim(),
          email: (c.email as string) ?? null,
          phone: (c.so_dien_thoai as string) ?? (c.phone as string) ?? null,
          headline: String(c.vi_tri ?? c.headline ?? "").trim(),
          skills: list(c.ky_nang ?? c.skills),
          yearsExperience: num(c.kinh_nghiem_nam ?? c.years_experience),
          cvText: String(c.cv_text ?? ""),
        },
      })),
    );
  }
  const objs = csvObjects(text);
  if (source === "topdev") {
    return finish(
      source,
      objs.map((o, i) => ({
        ref: o.topdev_id || `TD-${i + 1}`,
        raw: o,
        row: { fullName: o.full_name ?? "", email: o.email || null, phone: o.phone || null, headline: o.headline ?? "", skills: list(o.skills), yearsExperience: num(o.years_experience), cvText: o.cv_text ?? "" },
      })),
    );
  }
  if (source === "linkedin") {
    return finish(
      source,
      objs.map((o, i) => ({
        ref: o["Profile URL"] || `LI-${i + 1}`,
        raw: o,
        row: {
          fullName: `${o["First Name"] ?? ""} ${o["Last Name"] ?? ""}`.trim(),
          email: o["Email Address"] || null,
          phone: o["Phone Number"] || null,
          headline: o.Headline ?? "",
          skills: list(o.Skills),
          yearsExperience: num(o["Years of Experience"]),
          cvText: o.Summary ?? "",
        },
      })),
    );
  }
  const pick = (o: Record<string, string>, ...ks: string[]) => {
    for (const k of Object.keys(o)) if (ks.includes(k.toLowerCase().replace(/[^a-z]/g, ""))) return o[k];
    return "";
  };
  return finish(
    source,
    objs.map((o, i) => ({
      ref: pick(o, "id", "ref", "candidateid") || `CSV-${i + 1}`,
      raw: o,
      row: {
        fullName: pick(o, "name", "fullname", "hoten"),
        email: pick(o, "email", "emailaddress") || null,
        phone: pick(o, "phone", "phonenumber", "mobile", "sodienthoai") || null,
        headline: pick(o, "headline", "title", "position"),
        skills: list(pick(o, "skills", "kynang")),
        yearsExperience: num(pick(o, "years", "yearsexperience", "experience", "kinhnghiemnam")),
        cvText: pick(o, "cvtext", "cv", "summary", "resume"),
      },
    })),
  );
}

/** Split CV text into pages: explicit "--- Page N ---"/"Trang N" markers or form feeds, else ~3,000-char chunks. */
export function textToPages(text: string): CvPage[] {
  const t = (text ?? "").replace(/\r\n/g, "\n").normalize("NFC").trim();
  if (!t) return [{ page: 1, text: "" }];
  let parts = t.split(/\n?-{2,}\s*(?:Trang\s*\d+\s*\/\s*)?Page\s*\d+[^\n]*-{2,}\n?/i).filter((p) => p.trim());
  if (parts.length <= 1) parts = t.split("\f").filter((p) => p.trim());
  if (parts.length <= 1 && t.length > 3500) {
    parts = [];
    let rest = t;
    while (rest.length) {
      let cut = Math.min(rest.length, 3000);
      const nl = rest.lastIndexOf("\n", cut);
      if (nl > 1500 && cut < rest.length) cut = nl;
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
  }
  if (!parts.length) parts = [t];
  return parts.map((p, i) => ({ page: i + 1, text: p.trim() }));
}

/** Coverage of an extracted CV: pages with < 10 characters are treated as scanned images (OCR queue). */
export function extractionCoverage(pages: { page: number; text: string }[]) {
  const blankPages = pages.filter((p) => p.text.replace(/\s+/g, "").length < 10).map((p) => p.page);
  const pagesWithText = pages.length - blankPages.length;
  const chars = pages.reduce((n, p) => n + p.text.length, 0);
  const status: "full" | "partial_scanned" | "needs_ocr" = blankPages.length === 0 ? "full" : pagesWithText === 0 ? "needs_ocr" : "partial_scanned";
  return { pagesTotal: pages.length, pagesWithText, chars, status, blankPages };
}
