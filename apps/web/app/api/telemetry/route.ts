import { NextResponse } from "next/server";
import { EVENT_CATALOG } from "@pragmati/core";
import { z } from "zod";
import { apiTenantUser } from "@/lib/auth";
import { HttpError, emit, handle, repo } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/telemetry — newest-first structured JSON events for the caller's tenant. */
export const GET = handle(async (req: Request) => {
  const u = await apiTenantUser(req, "insights.view");
  const r = await repo();
  const limit = Math.min(500, Number(new URL(req.url).searchParams.get("limit") ?? 100));
  return NextResponse.json({ events: await r.listEvents(u.cfg.tenantId, limit), catalog: EVENT_CATALOG });
});

const Body = z.object({ name: z.enum(["evidence_expanded", "inspector_opened"]), properties: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}) });

/** POST /api/telemetry — allowlisted UI events (closed enum; values PII-scanned). */
export const POST = handle(async (req: Request) => {
  const u = await apiTenantUser(req);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Unknown or malformed UI event");
  const event = await emit(await repo(), u.cfg.tenantId, b.data.name, b.data.properties, { actorRole: u.role, surface: "workbench", metric: "adoption" });
  return NextResponse.json({ event });
});
