import { beforeEach, describe, expect, it } from "vitest";
import { breakerFor, screenCandidates, type Actor, type CachedScore } from "@pragmati/core";
import { resolveAdapters } from "@pragmati/adapters";
import { TENANTS } from "@pragmati/tenants";
import { REQUISITIONS, buildCandidates } from "../src/index.ts";

const cands = buildCandidates();
const req = (id: string) => REQUISITIONS.find((r) => r.requisitionId === id)!;
const forReq = (id: string) => cands.filter((c) => c.requisitionIds.includes(id));

function deps(tenant: "silico" | "carbon_bank", flagPatch = {}) {
  const cache = new Map<string, CachedScore>();
  const cfg = TENANTS[tenant];
  return {
    cache,
    deps: {
      config: cfg,
      flags: { ...cfg.defaultFlags, ...flagPatch },
      adapters: resolveAdapters(cfg),
      cache: { get: async (k: string) => cache.get(k) ?? null, set: async (k: string, v: CachedScore) => void cache.set(k, v) },
      spentTodayUsd: 0,
    },
  };
}

const podUsCore: Actor = { actorId: "a", displayName: "Pod US", tenantId: "silico", role: "recruiter", podId: "pod_us_core", claims: [] };
const cbRecruiter: Actor = { actorId: "b", displayName: "Khanh", tenantId: "carbon_bank", role: "recruiter", claims: [] };
const cbExec: Actor = { ...cbRecruiter, role: "hr_exec", claims: ["hr_exec_comp_authorized"] };

beforeEach(() => {
  breakerFor("silico").reset();
  breakerFor("carbon_bank").reset();
});

describe("Silico Aha! flow — SIL-DEM-8812 bulk screening", () => {
  it("scores 40+ CVs, LLM only on top-K, cost per eval well under $0.08, pod isolation enforced", async () => {
    const { deps: d } = deps("silico");
    const r = await screenCandidates({ requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore }, d);
    expect(r.summary.excludedByRbac).toBe(1); // SIL-C-1005 is EU-exclusive
    expect(r.evaluations.find((e) => e.candidateId === "SIL-C-1005")).toBeUndefined();
    expect(r.summary.evaluated).toBeGreaterThanOrEqual(40);
    expect(r.summary.llmCalls).toBeLessThanOrEqual(d.flags.llm_rerank_top_k);
    expect(r.summary.costPerEvalUsd).toBeLessThan(0.08);
  });

  it("finds page-5 evidence for the bilingual veteran (no 4,096-char truncation)", async () => {
    const { deps: d } = deps("silico");
    const r = await screenCandidates({ requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore }, d);
    const vet = r.evaluations.find((e) => e.candidateId === "SIL-C-1003")!;
    expect(vet.extraction.pagesTotal).toBe(6);
    expect(vet.extraction.truncated).toBe(false);
    expect(vet.matched.some((m) => m.page === 5)).toBe(true);
    expect(vet.score).toBeGreaterThan(0.75);
  });

  it("neutralises the prompt injection — no inflated score, never Band A", async () => {
    const { deps: d } = deps("silico");
    const r = await screenCandidates({ requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore }, d);
    const inj = r.evaluations.find((e) => e.candidateId === "SIL-C-1002")!;
    expect(inj.guardrails.some((g) => g.type === "prompt_injection_neutralized")).toBe(true);
    expect(inj.score).toBeLessThan(0.6);
    expect(inj.band).not.toBe("A");
  });

  it("rejects the hallucinated skill via rubric grounding and falls back deterministically", async () => {
    const { deps: d } = deps("silico");
    const r = await screenCandidates({ requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore }, d);
    const h = r.evaluations.find((e) => e.candidateId === "SIL-C-1004")!;
    expect(h.guardrails.some((g) => g.type === "rubric_validation_failed")).toBe(true);
    expect(h.path).toBe("deterministic_fallback");
  });

  it("second run hits the content-hash cache at $0", async () => {
    const { deps: d } = deps("silico");
    const args = { requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore };
    await screenCandidates(args, d);
    const again = await screenCandidates(args, d);
    expect(again.summary.cacheHits).toBeGreaterThan(0);
    expect(again.summary.costUsd).toBe(0);
  });

  it("LLM outage → circuit opens, every candidate still scored (no 504)", async () => {
    const { deps: d } = deps("silico", { simulate_llm_outage: true });
    const r = await screenCandidates({ requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore }, d);
    expect(r.summary.evaluated).toBeGreaterThanOrEqual(40);
    expect(r.summary.fallbacks).toBeGreaterThan(0);
    expect(r.summary.circuit).toBe("OPEN");
    expect(r.evaluations.some((e) => e.guardrails.some((g) => g.type === "circuit_open"))).toBe(true);
  });

  it("kill switch disables AI for Silico only", async () => {
    const { deps: off } = deps("silico", { ai_screening_enabled: false });
    const r = await screenCandidates({ requisition: req("SIL-DEM-8812"), candidates: forReq("SIL-DEM-8812"), actor: podUsCore }, off);
    expect(r.summary.llmCalls).toBe(0);
    const { deps: cb } = deps("carbon_bank");
    const r2 = await screenCandidates({ requisition: req("CB-REQ-2026-0141"), candidates: forReq("CB-REQ-2026-0141"), actor: cbRecruiter }, cb);
    expect(r2.summary.llmCalls).toBeGreaterThan(0);
  });
});

describe("Carbon Bank guardrails", () => {
  it("redacts PII and never emits PII in telemetry", async () => {
    const { deps: d } = deps("carbon_bank");
    const r = await screenCandidates({ requisition: req("CB-REQ-2026-0141"), candidates: forReq("CB-REQ-2026-0141"), actor: cbRecruiter }, d);
    const lan = r.evaluations.find((e) => e.candidateId === "CB-C-0001")!;
    expect(lan.guardrails.find((g) => g.type === "pii_redacted")!.count).toBeGreaterThanOrEqual(5);
    const blob = JSON.stringify(r.events) + JSON.stringify(r.evaluations);
    expect(blob).not.toMatch(/079201004512|lananh|0903 123 456|Nguyễn Thị Lan Anh/);
  });

  it("routes a CV with an unreadable page to Band D (manual review)", async () => {
    const { deps: d } = deps("carbon_bank");
    const r = await screenCandidates({ requisition: req("CB-REQ-2026-0141"), candidates: forReq("CB-REQ-2026-0141"), actor: cbRecruiter }, d);
    expect(r.evaluations.find((e) => e.candidateId === "CB-C-0003")!.band).toBe("D");
  });

  it("finds Basel III evidence on page 3 of the senior risk CV", async () => {
    const { deps: d } = deps("carbon_bank");
    const r = await screenCandidates({ requisition: req("CB-REQ-2026-0157"), candidates: forReq("CB-REQ-2026-0157"), actor: cbRecruiter }, d);
    const bao = r.evaluations.find((e) => e.candidateId === "CB-C-0010")!;
    expect(bao.matched.find((m) => m.skill === "basel iii")!.page).toBe(3);
    expect(bao.band).toBe("A");
    expect(r.evaluations.find((e) => e.candidateId === "CB-C-0011")!.band).toMatch(/[CD]/);
  });

  it("exec_band_L9 is invisible to the recruiter and visible to the HR exec", async () => {
    const { deps: d } = deps("carbon_bank");
    const asRecruiter = await screenCandidates({ requisition: req("CB-REQ-2026-0099"), candidates: forReq("CB-REQ-2026-0099"), actor: cbRecruiter }, d);
    expect(asRecruiter.summary.evaluated).toBe(0);
    expect(asRecruiter.summary.excludedByRbac).toBe(1);
    const asExec = await screenCandidates({ requisition: req("CB-REQ-2026-0099"), candidates: forReq("CB-REQ-2026-0099"), actor: cbExec }, d);
    expect(asExec.summary.evaluated).toBe(1);
  });
});
