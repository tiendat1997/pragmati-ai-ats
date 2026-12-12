/**
 * SHARED CORE — Guardrail #3: strict JSON rubric validation of every LLM output.
 * Nothing the model says is trusted until it parses against this schema AND passes
 * grounding checks (every cited skill must exist in the requisition).
 */
import { z } from "zod";

export const LlmRubricSchema = z
  .object({
    match_score: z.number().min(0).max(1),
    extracted_years_exp: z.number().min(0).max(60),
    matched_skills: z.array(z.string().min(1)).max(30),
    missing_skills: z.array(z.string().min(1)).max(30),
    rationale: z.string().min(10).max(600),
  })
  .strict();

export type LlmRubric = z.infer<typeof LlmRubricSchema>;

export type RubricCheck =
  | { ok: true; value: LlmRubric }
  | { ok: false; reason: string };

export function validateRubric(raw: string, allowedSkills: string[]): RubricCheck {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "LLM output is not valid JSON" };
  }
  const res = LlmRubricSchema.safeParse(parsed);
  if (!res.success) {
    return { ok: false, reason: `Schema violation: ${res.error.issues.map((i) => `${i.path.join(".") || "root"} ${i.message}`).join("; ")}` };
  }
  const allowed = new Set(allowedSkills.map((s) => s.toLowerCase()));
  const ungrounded = [...res.data.matched_skills, ...res.data.missing_skills].filter((s) => !allowed.has(s.toLowerCase()));
  if (ungrounded.length) {
    return { ok: false, reason: `Ungrounded skills not in requisition: ${ungrounded.join(", ")}` };
  }
  return { ok: true, value: res.data };
}
