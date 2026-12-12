/**
 * SHARED CORE — Tier-1 deterministic scorer (BM25-style skill taxonomy matcher).
 * Used (a) as the $0 pre-filter before LLM re-rank on top-K and (b) as the
 * circuit-breaker / kill-switch fallback. Reads the FULL multi-page CV — the legacy
 * 4,096-char slice that dropped page 2+ of senior CVs is removed by design.
 */
import type { CvPage, EvidenceItem, SkillRequirement } from "./types.ts";

export interface DeterministicResult {
  score: number;
  skillCoverage: number;
  yearsFit: number;
  matched: EvidenceItem[];
  missing: string[];
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "0 years Rust", "no Kafka", "without AWS", "chưa có Go" are NOT evidence.
const NEGATION = /(?:\b(?:no|not|never|without|zero|lacks?)\b|\b0\s*(?:years?|yrs?)\b|chưa(?: có)?|không(?: có)?)[^.,;\n]{0,12}$/iu;

export function findSkill(pages: CvPage[], req: SkillRequirement): EvidenceItem | null {
  const terms = [req.skill, ...(req.aliases ?? [])];
  for (const p of pages) {
    for (const term of terms) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(term)})(?=$|[^\\p{L}\\p{N}])`, "giu");
      let m: RegExpExecArray | null;
      while ((m = re.exec(p.text))) {
        const before = p.text.slice(Math.max(0, m.index + m[1].length - 24), m.index + m[1].length);
        if (NEGATION.test(before)) continue;
        const start = m.index + m[1].length;
        const end = start + m[2].length;
        const s0 = Math.max(0, start - 60);
        const s1 = Math.min(p.text.length, end + 60);
        return {
          claim: `Requirement "${req.skill}" evidenced`,
          skill: req.skill,
          page: p.page,
          charStart: start,
          charEnd: end,
          snippet: (s0 > 0 ? "…" : "") + p.text.slice(s0, s1).replace(/\s+/g, " ").trim() + (s1 < p.text.length ? "…" : ""),
        };
      }
    }
  }
  return null;
}

export function deterministicScore(pages: CvPage[], skills: SkillRequirement[], minYears: number, years: number): DeterministicResult {
  const matched: EvidenceItem[] = [];
  const missing: string[] = [];
  let got = 0;
  let total = 0;
  for (const s of skills) {
    total += s.weight;
    const ev = findSkill(pages, s);
    if (ev) {
      matched.push(ev);
      got += s.weight;
    } else {
      missing.push(s.skill);
    }
  }
  const skillCoverage = total ? got / total : 0;
  const yearsFit = minYears <= 0 ? 1 : Math.min(1, years / minYears);
  // Coverage dominates; tenure can only discount, never inflate.
  const score = Math.round((0.78 * skillCoverage + 0.22 * yearsFit) * 100) / 100;
  return { score, skillCoverage, yearsFit, matched, missing };
}
