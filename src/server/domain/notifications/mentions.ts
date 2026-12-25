import "server-only";
import { and, eq } from "drizzle-orm";
import { memberships, roles, user } from "@/server/db/schema";
import { systemDb } from "@/server/db/client";
import { hasPermission, type Permission } from "@/server/auth/permissions";
import { findMentions } from "@/lib/mentions";
import type { Actor } from "../_core/actor";
import { notifyUsers } from ".";

type Member = { userId: string; name: string; may: (p: Permission) => boolean };

/**
 * Alerts the teammates a note mentions. An alert repeats what the note says, so somebody who can't open the place it
 * was written in gets none. Gives back their names, for the person who wrote it.
 */
export async function alertMentioned(actor: Actor, body: string, o: { about: string; link: string; opens: (m: Member) => boolean }): Promise<string[]> {
  if (!body.includes("@")) return [];
  const rows = await systemDb()
    .select({ userId: memberships.userId, name: user.name, permissions: roles.permissions })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active")));
  const meant = new Set(findMentions(body, rows).flatMap((h) => h.userIds));
  const them = rows.filter((r) => meant.has(r.userId) && r.userId !== actor.userId);
  const [yes, no] = [[] as string[], [] as string[]];
  for (const r of them) {
    if (o.opens({ userId: r.userId, name: r.name, may: (p) => hasPermission(r.permissions, p) })) yes.push(r.userId);
    else no.push(r.name);
  }
  const words = body.length > 140 ? `${body.slice(0, 137)}…` : body;
  await notifyUsers(actor.organizationId, yes, { type: "note.mention", title: `${actor.userName} mentioned you in a note about ${o.about}`, body: words, link: o.link });
  return no;
}
