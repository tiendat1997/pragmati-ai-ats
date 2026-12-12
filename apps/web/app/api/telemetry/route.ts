import { NextResponse } from "next/server";
import { EVENT_CATALOG } from "@pragmati/core";
import { z } from "zod";
import { HttpError, emit, handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/telemetry — newest-first structured JSON events for the caller's tenant. */
export const GET = handle(async (req: Request) => {
  const { cfg } = resolveActor(req);
  const s = await store();
  const limit = Math.min(500, Number(new URL(req.url).searchParams.get("limit") ?? 100));
  return NextResponse.json({ events: await s.listEvents(cfg.tenantId, limit), catalog: EVENT_CATALOG });
});

const Body = z.object({ name: z.enum(["requisition_opened", "evidence_expanded", "inspector_opened", "tenant_switched"]), properties: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}) });

/** POST /api/telemetry — allowlisted client UI events (names are a closed enum; values are PII-scanned). */
export const POST = handle(async (req: Request) => {
  const { cfg, actor } = resolveActor(req);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Unknown or malformed UI event");
  const s = await store();
  const event = await emit(s, cfg.tenantId, b.data.name, b.data.properties, { actorRole: actor.role, surface: "workbench", metric: "adoption" });
  return NextResponse.json({ event });
});
