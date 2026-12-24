import "server-only";
import { z } from "zod";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, notificationPreferences, notifications, organizations, roles, user } from "@/server/db/schema";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { NOTIFICATION_TYPE_KEYS, NOTIFICATION_TYPES } from "@/lib/notification-types";
import { hasPermission, type Permission } from "@/server/auth/permissions";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { appUrl } from "@/lib/app-url";
import { teamThatSees } from "../outbound/seen-by";

type Note = { type: string; title: string; body?: string; link?: string };

/**
 * Delivers to the given people, honoring each person's preferences: in-app (default on) and an email copy
 * (default off). Email copies go through the normal email path, so they're recorded honestly when email isn't connected.
 */
async function deliver(organizationId: string, userIds: string[], n: Note) {
  if (!userIds.length) return 0;
  const db = systemDb();
  const prefs = await db
    .select()
    .from(notificationPreferences)
    .where(and(eq(notificationPreferences.organizationId, organizationId), eq(notificationPreferences.type, n.type), inArray(notificationPreferences.userId, userIds)));
  const pref = (u: string) => prefs.find((p) => p.userId === u);
  const inApp = userIds.filter((u) => pref(u)?.inApp ?? true);
  if (inApp.length) await db.insert(notifications).values(inApp.map((userId) => ({ organizationId, userId, ...n })));
  const emailByDefault = !!NOTIFICATION_TYPES.find((t) => t.key === n.type)?.defaultEmail;
  const emailTo = userIds.filter((u) => pref(u)?.email ?? emailByDefault);
  if (emailTo.length) {
    const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, organizationId));
    const people = await db.select({ id: user.id, email: user.email }).from(user).where(inArray(user.id, emailTo));
    const url = n.link ? `${appUrl()}${n.link}` : undefined;
    for (const p of people)
      await sendEmail({
        organizationId,
        to: p.email,
        subject: n.title,
        category: `notification.${n.type}`,
        html: emailLayout({ businessName: org?.name ?? "", heading: n.title, bodyHtml: n.body ? `<p>${escapeHtml(n.body)}</p>` : "", action: url ? { label: "Open", url } : undefined }),
        text: [n.title, n.body, url].filter(Boolean).join("\n"),
      });
  }
  return inApp.length;
}

/** System-side: notify every active member who has a permission. */
export async function notifyMembersWithPermission(organizationId: string, permission: Permission | Permission[], n: Note, opts: { excludeUserId?: string | null; /** Leaves out people who don't see this prospect. */ aboutProspect?: string | null } = {}) {
  const db = systemDb();
  const sees = await teamThatSees(organizationId, opts.aboutProspect);
  const members = await db
    .select({ userId: memberships.userId, permissions: roles.permissions })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active")));
  const perms = [permission].flat();
  const targets = members.filter((m) => perms.some((p) => hasPermission(m.permissions, p)) && m.userId !== opts.excludeUserId && sees(m.userId)).map((m) => m.userId);
  return deliver(organizationId, targets, n);
}

/** System-side: tells one person about a prospect, or everybody with the permission when that person doesn't see it (any more). */
export async function notifyAboutProspect(organizationId: string, prospectId: string | null, userId: string | null | undefined, permission: Permission, n: Note) {
  if (userId && (await teamThatSees(organizationId, prospectId))(userId)) return deliver(organizationId, [userId], n);
  return notifyMembersWithPermission(organizationId, permission, n, { aboutProspect: prospectId });
}

export async function notifyUser(organizationId: string, userId: string, n: Note) {
  return deliver(organizationId, [userId], n);
}

export async function notifyUsers(organizationId: string, userIds: string[], n: Note, opts: { excludeUserId?: string | null } = {}) {
  return deliver(organizationId, [...new Set(userIds)].filter((u) => u !== opts.excludeUserId), n);
}

// ---------- Preferences ----------

export async function myNotificationPreferences(actor: Actor) {
  return query(actor, null, (tx) => tx.select().from(notificationPreferences).where(and(eq(notificationPreferences.organizationId, actor.organizationId), eq(notificationPreferences.userId, actor.userId!))));
}

export const saveNotificationPreferences = defineCommand({
  name: "notifications.savePreferences",
  permission: null,
  input: z.object({ prefs: z.array(z.object({ type: z.string().refine((t) => NOTIFICATION_TYPE_KEYS.has(t), "Unknown notification"), inApp: z.boolean(), email: z.boolean() })).max(100) }),
  run: async ({ tx, actor }, input) => {
    for (const p of input.prefs)
      await tx
        .insert(notificationPreferences)
        .values({ organizationId: actor.organizationId, userId: actor.userId!, type: p.type, inApp: p.inApp, email: p.email })
        .onConflictDoUpdate({ target: [notificationPreferences.organizationId, notificationPreferences.userId, notificationPreferences.type], set: { inApp: p.inApp, email: p.email, updatedAt: new Date() } });
  },
});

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
