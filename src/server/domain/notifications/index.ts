import "server-only";
import { z } from "zod";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, notifications, roles } from "@/server/db/schema";
import { hasPermission, type Permission } from "@/server/auth/permissions";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";

/** System-side: notify every active member who has a permission. */
export async function notifyMembersWithPermission(
  organizationId: string,
  permission: Permission,
  n: { type: string; title: string; body?: string; link?: string },
  opts: { excludeUserId?: string | null } = {},
) {
  const db = systemDb();
  const members = await db
    .select({ userId: memberships.userId, permissions: roles.permissions })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active")));
  const targets = members.filter((m) => hasPermission(m.permissions, permission) && m.userId !== opts.excludeUserId);
  if (!targets.length) return 0;
  await db.insert(notifications).values(targets.map((t) => ({ organizationId, userId: t.userId, ...n })));
  return targets.length;
}

export async function notifyUser(organizationId: string, userId: string, n: { type: string; title: string; body?: string; link?: string }) {
  await systemDb().insert(notifications).values({ organizationId, userId, ...n });
}

export async function listMyNotifications(actor: Actor, limit = 30) {
  return query(actor, null, async (tx) => {
    const items = await tx
      .select()
      .from(notifications)
      .where(and(eq(notifications.organizationId, actor.organizationId), eq(notifications.userId, actor.userId!)))
      .orderBy(desc(notifications.createdAt))
      .limit(limit);
    const [{ unread }] = await tx
      .select({ unread: count() })
      .from(notifications)
      .where(and(eq(notifications.organizationId, actor.organizationId), eq(notifications.userId, actor.userId!), isNull(notifications.readAt)));
    return { items, unread };
  });
}

export const markNotificationsRead = defineCommand({
  name: "notifications.markRead",
  permission: null,
  input: z.object({ ids: z.array(z.uuid()).optional() }),
  run: async ({ tx, actor }, input) => {
    const base = and(eq(notifications.organizationId, actor.organizationId), eq(notifications.userId, actor.userId!), isNull(notifications.readAt));
    await tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(input.ids?.length ? and(base, sql`${notifications.id} = any(${input.ids})`) : base);
  },
});
