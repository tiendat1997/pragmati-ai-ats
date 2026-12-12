import { beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@pragmati/core";
import { MemoryDb, Repo, seedDatabase, SEED_USERS } from "../src/index.ts";

const repo = new Repo(new MemoryDb());
const cbRecruiter: Actor = { actorId: "u_cb_khanh", displayName: "Khanh", tenantId: "carbon_bank", role: "recruiter", claims: [] };
const cbExec: Actor = { ...cbRecruiter, actorId: "u_cb_thao", role: "tenant_admin", claims: ["hr_exec_comp_authorized"] };
const siUs: Actor = { actorId: "u_si_uscore", displayName: "An", tenantId: "silico", role: "recruiter", podId: "pod_us_core", claims: [] };
const siEu: Actor = { ...siUs, podId: "pod_eu_insurtech" };

beforeAll(async () => {
  await seedDatabase(repo, "Test-password-1");
});

describe("seeded accounts", () => {
  it("creates staff for each customer with hashed passwords", async () => {
    expect((await repo.listUsers("carbon_bank")).length).toBeGreaterThanOrEqual(4);
    expect((await repo.listUsers("silico")).length).toBeGreaterThanOrEqual(4);
    const u = await repo.findUserByEmail(SEED_USERS[0].email.toUpperCase());
    expect(u?.passwordHash.startsWith("scrypt$")).toBe(true);
  });
});

describe("tenant, tier and pod scoping in queries", () => {
  it("never returns another tenant's data", async () => {
    const cb = await repo.searchCandidates(cbRecruiter, { limit: 1000 });
    expect(cb.every((c) => c.tenantId === "carbon_bank")).toBe(true);
    expect(await repo.getRequisition("silico", "CB-REQ-2026-0141")).toBeNull();
  });
  it("hides exec_band_L9 from recruiters at query time", async () => {
    expect((await repo.listRequisitions(cbRecruiter)).some((r) => r.confidentialityTier === "exec_band_L9")).toBe(false);
    expect((await repo.listRequisitions(cbExec)).some((r) => r.confidentialityTier === "exec_band_L9")).toBe(true);
    expect((await repo.searchCandidates(cbRecruiter, { text: "Treasury" })).length).toBe(0);
    expect((await repo.searchCandidates(cbExec, { text: "Treasury" })).length).toBe(1);
  });
  it("scopes requisitions by pod and hides other pods' exclusive candidates", async () => {
    expect((await repo.listRequisitions(siEu)).map((r) => r.requisitionId)).toEqual(["SIL-DEM-8820"]);
    const us = await repo.searchCandidates(siUs, { limit: 1000 });
    expect(us.some((c) => c.candidateId === "SIL-C-1005")).toBe(false);
    const eu = await repo.searchCandidates(siEu, { limit: 1000 });
    expect(eu.some((c) => c.candidateId === "SIL-C-1005")).toBe(true);
  });
  it("finds duplicates by normalised contact", async () => {
    const c = (await repo.searchCandidates(siUs, { text: "Phan Đức Thịnh" }))[0];
    const hits = await repo.findCandidateByContact("silico", c.emailNorm ?? null, null);
    expect(hits[0].candidateId).toBe(c.candidateId);
  });
});

describe("conditional stage moves (no lost updates)", () => {
  it("moves only from the expected stage", async () => {
    const [app] = await repo.listApplicationsByRequisition("carbon_bank", "CB-REQ-2026-0157");
    expect(await repo.moveApplication("carbon_bank", app.applicationId, "sourced", "screening", "t")).toBe(1);
    expect(await repo.moveApplication("carbon_bank", app.applicationId, "sourced", "screening", "t")).toBe(0);
    const after = await repo.getApplication("carbon_bank", app.applicationId);
    expect(after?.stage).toBe("screening");
    expect(after?.history.at(-1)?.to).toBe("screening");
  });
});

describe("pod-private notes", () => {
  it("are only visible to the authoring pod", async () => {
    await repo.addNote({ noteId: "n1", tenantId: "silico", candidateId: "SIL-C-1001", podId: "pod_us_core", authorId: "a", authorName: "A", body: "CONFIDENTIAL client budget", createdAt: new Date().toISOString() });
    expect((await repo.listNotes("silico", "SIL-C-1001", "pod_us_core")).length).toBe(1);
    expect((await repo.listNotes("silico", "SIL-C-1001", "pod_eu_insurtech")).length).toBe(0);
    expect((await repo.listNotes("silico", "SIL-C-1001", undefined)).length).toBe(0);
  });
});
