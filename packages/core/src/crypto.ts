/** SHARED CORE — hashing & signing (server-only: uses node:crypto). */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const uid = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
export const hmac = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const b64u = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64u = (s: string) => Buffer.from(s, "base64url").toString("utf8");

export interface GuestTokenPayload {
  t: string; // tenant id
  r: string; // requisition id
  c: string[]; // candidate ids on the shortlist
  pod?: string; // pod scope (Silico)
  aud: "client_hiring_manager" | "risk_reviewer";
  exp: number; // epoch ms
  jti: string;
}

/** Time-boxed, pod-scoped, seat-less review token (replaces HTTP 403 ERR_HCM_SEAT_REQUIRED). */
export function signGuestToken(p: GuestTokenPayload, secret: string): string {
  const body = b64u(JSON.stringify(p));
  return `${body}.${hmac(secret, body)}`;
}

export function verifyGuestToken(token: string, secret: string, now = Date.now()):
  | { ok: true; payload: GuestTokenPayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" } {
  const [body, sig] = token.split(".");
  if (!body || !sig) return { ok: false, reason: "malformed" };
  if (!safeEqual(sig, hmac(secret, body))) return { ok: false, reason: "bad_signature" };
  let payload: GuestTokenPayload;
  try {
    payload = JSON.parse(unb64u(body));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (payload.exp < now) return { ok: false, reason: "expired" };
  return { ok: true, payload };
}
