import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { memberships, organizations, roles } from "@/server/db/schema";
import { systemDb } from "@/server/db/client";
import { hasPermission } from "@/server/auth/permissions";

/**
 * Who on the team may see a prospect, for alerts: an alert says who somebody is and what they wrote. Everybody, unless
 * the business has people work with their own prospects only (migration 0114 holds the rule).
 */
export async function teamThatSees(organizationId: string, prospectId: string | null | undefined): Promise<(userId: string) => boolean> {
  if (!prospectId) return () => true;
  const db = systemDb();
  const [o] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  if (!o?.settings.ownProspectsOnly) return () => true;
  const team = await db
    .select({ id: memberships.userId, permissions: roles.permissions, theirs: sql<boolean>`exists (select 1 from app_prospects_of(${organizationId}, ${memberships.userId}, ${prospectId}))` })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active")));
  const sees = new Set(team.filter((m) => m.theirs || hasPermission(m.permissions, "reports.view")).map((m) => m.id));
  return (userId) => sees.has(userId);
}
