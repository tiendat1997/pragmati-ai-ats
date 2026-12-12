/**
 * SHARED CORE — authentication primitives (server-only).
 * Passwords: scrypt (N=16384, r=8, p=1, 64-byte key, per-user salt), constant-time compare.
 * Sessions: HMAC-SHA256 signed JSON with expiry + per-user session version (logout-everywhere,
 * password change and deactivation invalidate every existing session).
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { hmac, safeEqual } from "./crypto.ts";

const N = 16384;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize("NFKC"), salt, 64, { N, r: 8, p: 1 });
  return `scrypt$${N}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, n, saltB64, keyB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !keyB64) return false;
  const key = Buffer.from(keyB64, "base64");
  const got = scryptSync(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), key.length, { N: Number(n), r: 8, p: 1 });
  return got.length === key.length && timingSafeEqual(got, key);
}

export function passwordProblems(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use letters and at least one digit.";
  return null;
}

export function generateTempPassword(): string {
  const a = randomBytes(9).toString("base64url");
  return `${a}9a`;
}

export interface SessionClaims {
  uid: string;
  sv: number; // session version
  exp: number; // epoch ms
}

export const SESSION_TTL_MS = 8 * 3600 * 1000; // one working day (Carbon Bank VDI policy)

export function signSession(c: SessionClaims, secret: string): string {
  const body = Buffer.from(JSON.stringify(c)).toString("base64url");
  return `${body}.${hmac(secret, `session:${body}`)}`;
}

export function verifySession(token: string | undefined | null, secret: string, now = Date.now()): SessionClaims | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, hmac(secret, `session:${body}`))) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionClaims;
    return c.exp > now ? c : null;
  } catch {
    return null;
  }
}
