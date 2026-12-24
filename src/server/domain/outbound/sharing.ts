import "server-only";
import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { memberships, organizations, outboundProspects, roles, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { hasPermission } from "@/server/auth/permissions";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, precondition } from "../_core/errors";
import { uuidOrNull } from "../_core/schemas";
import { agencyQuery, assertAgency, assertMember, getProspect, recordActivity } from "./gate";

/** Whose prospect it is: changing it, sharing a group out, and taking turns with new ones. */

/** The people out of a list who still work here, in the order they were given. */
async function stillHere(tx: Tx, organizationId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await tx.select({ id: memberships.userId, name: user.name }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active"), inArray(memberships.userId, ids)));
  return ids.flatMap((id) => rows.find((r) => r.id === id) ?? []);
}

/** Gives prospects to somebody, or to nobody. Open deals that were with the owner before go along; closed ones stay with whoever closed them. */
export async function giveTo(tx: Tx, organizationId: string, prospectIds: string[], ownerId: string | null) {
  if (!prospectIds.length) return 0;
  // Prospects first and in one order, so two people sharing out at once wait for each other instead of getting stuck.
  await tx.execute(sql`select 1 from outbound_prospects p where p.organization_id = ${organizationId} and ${inArray(sql`p.id`, prospectIds)} order by p.id for update`);
  await tx.execute(sql`
    update outbound_deals d set owner_id = ${ownerId} from outbound_prospects p
    where p.id = d.prospect_id and p.organization_id = ${organizationId} and d.organization_id = ${organizationId} and ${inArray(sql`p.id`, prospectIds)}
      and d.status = 'open' and (d.owner_id is null or d.owner_id = p.owner_id) and d.owner_id is distinct from ${ownerId}`);
  const P = outboundProspects;
  return (await tx.update(P).set({ ownerId }).where(and(eq(P.organizationId, organizationId), inArray(P.id, prospectIds))).returning({ id: P.id })).length;
}

/** Shares prospects out evenly, like dealing cards. `from` is how many were dealt before, so a long list done in parts stays even. */
export async function dealOut(tx: Tx, organizationId: string, prospectIds: string[], userIds: string[], from = 0) {
  let changed = 0;
  for (let i = 0; i < userIds.length; i++) changed += await giveTo(tx, organizationId, prospectIds.filter((_, n) => (from + n) % userIds.length === i), userIds[i]);
  return changed;
}

/** Everybody a group can be shared between: named once, and all of them working here. */
export async function assertTeam(tx: Tx, actor: Pick<Actor, "organizationId">, userIds: string[]) {
  const ids = [...new Set(userIds)];
  if (!ids.length) throw invalid("Choose who to share them between");
  if ((await stillHere(tx, actor.organizationId, ids)).length !== ids.length) throw invalid("Choose active team members");
  return ids;
}

/**
 * Whose turn it is at one workflow step: whoever got somebody longest ago. New people go next, then wait their turn
 * like everybody else. People who left are passed over.
 */
export async function takeTurn(tx: Tx, organizationId: string, at: { workflowId: string; stepId: string }, userIds: string[]): Promise<{ id: string; name: string } | null> {
  const team = await stillHere(tx, organizationId, [...new Set(userIds)]);
  if (team.length < 2) return team[0] ?? null;
  // Two new leads at the same moment go one after the other, so they don't both go to the same person.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`turns:${at.workflowId}:${at.stepId}`}, 0))`);
  const had = await tx.execute<{ user_id: string }>(sql`select user_id from outbound_turns where workflow_id = ${at.workflowId} and step_id = ${at.stepId} order by last_at`);
  const order = had.map((h) => h.user_id);
  const next = team.find((t) => !order.includes(t.id)) ?? team.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id))[0];
  await tx.execute(sql`
    insert into outbound_turns (organization_id, workflow_id, step_id, user_id, last_at) values (${organizationId}, ${at.workflowId}, ${at.stepId}, ${next.id}, clock_timestamp())
    on conflict (workflow_id, step_id, user_id) do update set last_at = excluded.last_at`);
  return next;
}

/** Somebody who only sees their own prospects can take one that's free or let theirs go. Handing them to others is for people who see everybody's. */
export function assertMayGive(actor: Pick<Actor, "ownProspectsOnly" | "userId">, to: string | null | undefined) {
  if (actor.ownProspectsOnly && to !== null && to !== actor.userId) throw precondition("You can take a prospect yourself or let it go. Ask somebody who sees all prospects to give it to someone else.");
}

/** The switch: people who can't see reports only work with their own prospects. */
export const setOwnProspectsOnly = defineCommand({
  name: "outbound.setOwnProspectsOnly",
  permission: "settings.manage",
  input: z.object({ on: z.boolean() }),
  run: async ({ tx, actor }, { on }) => {
    await assertAgency(tx, actor);
    await tx.update(organizations).set({ settings: sql`${organizations.settings} || ${JSON.stringify({ ownProspectsOnly: on })}::jsonb` }).where(eq(organizations.id, actor.organizationId));
  },
});

/** Whether it's on, and who it's for. */
export const whoSeesWhat = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const team = await tx.select({ name: user.name, permissions: roles.permissions }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).innerJoin(roles, eq(roles.id, memberships.roleId)).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active"))).orderBy(user.name);
    const works = team.filter((t) => hasPermission(t.permissions, "leads.view"));
    const names = (all: boolean) => works.filter((t) => hasPermission(t.permissions, "reports.view") === all).map((t) => t.name);
    return { on: !!o.settings.ownProspectsOnly, own: names(false), all: names(true) };
  });

export const setOwner = defineCommand({
  name: "outbound.setOwner",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), ownerId: uuidOrNull }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const p = await getProspect(tx, actor, v.id);
    const to = v.ownerId ?? null;
    if (to === p.ownerId) return;
    await assertMember(tx, actor, to);
    assertMayGive(actor, to);
    await giveTo(tx, actor.organizationId, [p.id], to);
    const [who] = to ? await stillHere(tx, actor.organizationId, [to]) : [];
    await recordActivity(tx, actor, p.id, { kind: "person", title: who ? `Given to ${who.name}` : "Has no owner now" });
  },
});
