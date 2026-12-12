import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor, Permission, PublicUser, TenantConfig, User } from "@pragmati/core";
import { can, verifySession } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { HttpError, repo, sessionSecret } from "./server";

export const SESSION_COOKIE = "pragmati_session";

export interface SessionUser extends PublicUser {
  cfg: TenantConfig | null;
  actor: Actor | null; // null for platform staff (no tenant data access)
}

function toSessionUser(u: User): SessionUser {
  const { passwordHash: _p, ...pub } = u;
  const cfg = u.tenantId ? TENANTS[u.tenantId] : null;
  const actor: Actor | null = u.tenantId ? { actorId: u.userId, displayName: u.name, tenantId: u.tenantId, role: u.role, podId: u.podId, claims: u.claims } : null;
  return { ...pub, cfg, actor };
}

async function userFromToken(token: string | undefined): Promise<SessionUser | null> {
  const claims = verifySession(token, sessionSecret());
  if (!claims) return null;
  const r = await repo();
  const u = await r.getUser(claims.uid);
  // Deactivation, password change and "log out everywhere" bump sessionVersion → old cookies die.
  if (!u || !u.active || u.sessionVersion !== claims.sv) return null;
  return toSessionUser(u);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return userFromToken(jar.get(SESSION_COOKIE)?.value);
}

/** Pages: redirect to /login when signed out; redirect home when the permission is missing. */
export async function requireUser(perm?: Permission): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  if (perm && !can(u.role, perm)) redirect("/dashboard?denied=1");
  return u;
}

/** Tenant pages: the user must belong to a client tenant. */
export async function requireTenantUser(perm?: Permission): Promise<SessionUser & { cfg: TenantConfig; actor: Actor }> {
  const u = await requireUser(perm);
  if (!u.cfg || !u.actor) redirect("/dashboard");
  return u as SessionUser & { cfg: TenantConfig; actor: Actor };
}

/** Route handlers: 401/403 instead of redirects. */
export async function apiUser(req: Request, perm?: Permission): Promise<SessionUser> {
  const cookie = req.headers.get("cookie") ?? "";
  const token = cookie
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const u = await userFromToken(token ? decodeURIComponent(token) : undefined);
  if (!u) throw new HttpError(401, "Sign in required");
  if (perm && !can(u.role, perm)) throw new HttpError(403, "You don't have permission for this action");
  return u;
}

export async function apiTenantUser(req: Request, perm?: Permission) {
  const u = await apiUser(req, perm);
  if (!u.cfg || !u.actor) throw new HttpError(403, "This action needs a client tenant account");
  return u as SessionUser & { cfg: TenantConfig; actor: Actor };
}
