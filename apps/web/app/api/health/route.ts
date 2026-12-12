import { NextResponse } from "next/server";
import { store } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = Date.now();
  const s = await store();
  return NextResponse.json({
    ok: true,
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    store: s.kind,
    mongoConfigured: Boolean(process.env.MONGODB_URI),
    llm: process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock",
    latencyMs: Date.now() - t0,
    at: new Date().toISOString(),
  });
}
