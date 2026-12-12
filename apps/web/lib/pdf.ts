import "server-only";
import type { CvPage } from "@pragmati/core";
import { textToPages } from "@pragmati/core";

export const MAX_CV_BYTES = 8 * 1024 * 1024; // candidates send 2–8 MB bilingual PDFs

/** Extract a CV file into pages. PDF: one entry per PDF page (no character slicing). TXT: page markers. */
export async function extractCv(file: File): Promise<{ pages: CvPage[]; text: string; kind: "pdf" | "text" }> {
  if (file.size > MAX_CV_BYTES) throw new Error("CV file is larger than 8 MB.");
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = (text as string[]).map((t, i) => ({ page: i + 1, text: t.normalize("NFC").trim() }));
    return { pages, text: pages.map((p) => p.text).join("\n"), kind: "pdf" };
  }
  if (name.endsWith(".txt") || name.endsWith(".md") || file.type.startsWith("text/")) {
    const text = new TextDecoder("utf-8").decode(buf);
    return { pages: textToPages(text), text, kind: "text" };
  }
  throw new Error("Upload the CV as PDF or TXT.");
}
