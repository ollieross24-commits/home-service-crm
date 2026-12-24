import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { auth } from "./auth";
import { systemDb } from "@/server/db/client";
import { memberships, organizations, roles, user } from "@/server/db/schema";
import type { Actor } from "@/server/domain/_core/actor";
import { can } from "@/server/domain/_core/actor";
import { hasPermission, type Permission } from "./permissions";

export const ACTIVE_ORG_COOKIE = "active_org";

export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/** Loads the actor for a user in a given org (or their first active org). Returns null if no active membership. */
export async function loadActor(userId: string, preferredOrgId?: string | null): Promise<Actor | null> {
  const db = systemDb();
  const rows = await db
    .select({
      membershipId: memberships.id,
      organizationId: organizations.id,
      organizationName: organizations.name,
      timezone: organizations.timezone,
      currency: organizations.currency,
      industries: organizations.industries,
      settings: organizations.settings,
      roleKey: roles.key,
      roleName: roles.name,
      permissions: roles.permissions,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    // A banned person gets nothing, including through calendar and Claude/ChatGPT links, which don't use a session.
    .innerJoin(user, and(eq(user.id, memberships.userId), isNull(user.bannedAt)))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), isNull(organizations.deletedAt)))
    .orderBy(asc(memberships.createdAt));
  if (rows.length === 0) return null;
  const chosen = rows.find((r) => r.organizationId === preferredOrgId) ?? rows[0];
  return {
    type: "user",
    userId,
    userName: "",
    userEmail: null,
    organizationId: chosen.organizationId,
    organizationName: chosen.organizationName,
    timezone: chosen.timezone,
    currency: chosen.currency,
    membershipId: chosen.membershipId,
    roleKey: chosen.roleKey,
    roleName: chosen.roleName,
    permissions: chosen.permissions,
    industries: chosen.industries,
    ownProspectsOnly: !!chosen.settings.ownProspectsOnly && !hasPermission(chosen.permissions, "reports.view"),
  };
}

/** Current actor or null (not signed in / no active membership). Cached per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const session = await getSession();
  if (!session) return null;
  const preferred = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value ?? null;
  const actor = await loadActor(session.user.id, preferred);
  if (!actor) return null;
  return { ...actor, userName: session.user.name, userEmail: session.user.email };
});

/** For pages/actions that require a signed-in member. Redirects otherwise. */
export async function requireActor(): Promise<Actor> {
  const session = await getSession();
  if (!session) redirect("/login");
  const actor = await getActor();
  if (!actor) {
    // First run: no organization exists yet, so send the user to setup.
    const [{ n }] = await systemDb().select({ n: count() }).from(organizations);
    redirect(n === 0 ? "/setup" : "/no-access");
  }
  return actor;
}

/** Require a permission for a page. Renders the "no access" page if missing. */
export async function requirePagePermission(perm: Permission | Permission[]): Promise<Actor> {
  const actor = await requireActor();
  const list = Array.isArray(perm) ? perm : [perm];
  if (!list.some((p) => can(actor, p))) redirect("/no-access?reason=permission");
  return actor;
}
