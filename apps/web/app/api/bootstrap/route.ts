import { NextResponse } from "next/server";
import { handle, resolveActor, store } from "@/lib/server";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const { cfg, actor } = resolveActor(req);
  const s = await store();
  const flags = await s.getFlags(cfg.tenantId);
  return NextResponse.json({ tenant: cfg, actor, flags, store: s.kind, llm: process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock" });
});
