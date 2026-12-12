import { NextResponse } from "next/server";
import { store } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = Date.now();
  const s = await store();
  return NextResponse.json({
    ok: true,
    store: s.kind,
    mongoConfigured: Boolean(process.env.MONGODB_URI),
    llm: process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock",
    latencyMs: Date.now() - t0,
    at: new Date().toISOString(),
  });
}
