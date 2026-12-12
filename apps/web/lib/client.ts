"use client";
import type { TenantId } from "@pragmati/core/client";

export interface Ctx {
  tenant: TenantId;
  persona: string;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(ctx: Ctx, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", "x-tenant": ctx.tenant, "x-persona": ctx.persona, ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (j as { error?: string }).error ?? `HTTP ${res.status}`);
  return j as T;
}

/** Reads an NDJSON stream line by line (used by the async screening endpoint). */
export async function streamNdjson(ctx: Ctx, path: string, body: unknown, onLine: (o: Record<string, unknown>) => void) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-tenant": ctx.tenant, "x-persona": ctx.persona },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (j as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onLine(JSON.parse(line));
    }
  }
  if (buf.trim()) onLine(JSON.parse(buf));
}

export const fmtUsd = (n: number | null | undefined, d = 4) => (n === null || n === undefined ? "—" : `$${n.toFixed(d)}`);
export const fmtMs = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n >= 1000 ? `${(n / 1000).toFixed(2)}s` : `${Math.round(n)}ms`);
