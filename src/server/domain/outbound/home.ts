import "server-only";
import { z } from "zod";
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { outboundBookings, outboundHomes, outboundProspects, outboundViews, tasks } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { CARD_KEYS, MAX_COUNTED, readLayout, type HomeCard } from "@/lib/outbound-home";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { forbidden } from "../_core/errors";
import { assertAgency } from "./gate";
import { audienceSql } from "./contacts";

/** How somebody arranged their Outbound home, and the numbers they put on it. */

const H = outboundHomes;
const B = outboundBookings;

export async function homeOf(tx: Tx, actor: Actor) {
  const [row] = actor.userId ? await tx.select({ layout: H.layout }).from(H).where(and(eq(H.organizationId, actor.organizationId), eq(H.userId, actor.userId))) : [];
  const layout = readLayout(row?.layout);
  const views = await tx.select({ id: outboundViews.id, name: outboundViews.name, rules: outboundViews.rules }).from(outboundViews).where(eq(outboundViews.organizationId, actor.organizationId)).orderBy(asc(outboundViews.sortOrder), asc(outboundViews.createdAt)).limit(40);
  const counted: { id: string; name: string; count: number }[] = [];
  for (const id of layout.lists) {
    const v = views.find((x) => x.id === id);
    if (!v) continue;
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundProspects).where(audienceSql(actor.organizationId, { rules: v.rules }));
    counted.push({ id, name: v.name, count: n });
  }
  // A smart list that was deleted isn't kept either.
  return { layout: { ...layout, lists: counted.map((c) => c.id) }, counted, views: views.map(({ id, name }) => ({ id, name })) };
}

/** The meetings somebody is in during the next seven days. */
export const nextMeetings = (tx: Tx, actor: Actor, now: Date) =>
  tx
    .select({ id: B.id, title: B.title, startsAt: B.startsAt, how: B.how, prospectId: B.prospectId, company: outboundProspects.company })
    .from(B)
    .leftJoin(outboundProspects, eq(outboundProspects.id, B.prospectId))
    .where(and(eq(B.organizationId, actor.organizationId), isNull(B.withId), eq(B.status, "booked"), gt(B.endsAt, now), lt(B.startsAt, new Date(now.getTime() + 7 * 86400_000)), or(eq(B.hostId, actor.userId!), sql`exists (select 1 from outbound_bookings w where w.with_id = ${B}.id and w.host_id = ${actor.userId})`)))
    .orderBy(asc(B.startsAt), asc(B.createdAt))
    .limit(6);

/** What somebody still has to do for prospects, soonest first. */
export const myTodos = (tx: Tx, actor: Actor) =>
  tx
    .select({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, repeat: tasks.repeat, prospectId: outboundProspects.id, company: outboundProspects.company })
    .from(tasks)
    .innerJoin(outboundProspects, eq(outboundProspects.id, tasks.entityId))
    .where(and(eq(tasks.organizationId, actor.organizationId), eq(outboundProspects.organizationId, actor.organizationId), eq(tasks.entityType, "outbound_prospect"), eq(tasks.assigneeId, actor.userId!), isNull(tasks.completedAt), isNull(tasks.deletedAt)))
    .orderBy(sql`${tasks.dueAt} asc nulls last`, asc(tasks.createdAt))
    .limit(8);

const card = z.enum(CARD_KEYS as [HomeCard, ...HomeCard[]]);
export const saveHome = defineCommand({
  name: "outbound.saveHome",
  permission: "leads.view",
  input: z.object({ order: z.array(card).max(CARD_KEYS.length), hidden: z.array(card).max(CARD_KEYS.length), lists: z.array(z.uuid()).max(MAX_COUNTED, `Choose up to ${MAX_COUNTED} smart lists`) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (!actor.userId) throw forbidden();
    const own = v.lists.length ? await tx.select({ id: outboundViews.id }).from(outboundViews).where(and(eq(outboundViews.organizationId, actor.organizationId), inArray(outboundViews.id, v.lists))) : [];
    const layout = readLayout({ ...v, lists: v.lists.filter((id) => own.some((o) => o.id === id)) });
    await tx.insert(H).values({ organizationId: actor.organizationId, userId: actor.userId, layout }).onConflictDoUpdate({ target: [H.organizationId, H.userId], set: { layout } });
    return layout;
  },
});
