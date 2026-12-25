import "server-only";
import { z } from "zod";
import { sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { defineCommand } from "../_core/command";
import { assertAgency, getProspect, visitorCtx } from "./gate";

/**
 * Who wrote and hasn't had an answer. `waiting_since` is the first thing they wrote that nobody answered; it goes
 * away when a person writes back, reaches them by phone, books them in or says there's nothing to answer. Automatic
 * messages never count as an answer.
 */

/** They wrote. Someone who was already waiting keeps their place. */
export async function theyWrote(tx: Tx, organizationId: string, prospectId: string) {
  await tx.execute(sql`update outbound_prospects set waiting_since = now() where id = ${prospectId} and organization_id = ${organizationId} and waiting_since is null`);
}

/**
 * They asked not to be texted or emailed any more. That settles what they wrote that way; a question they asked some
 * other way still needs its answer. The few minutes are because a text carries the time it was sent, not when it arrived.
 */
export async function stoppedBy(tx: Tx, organizationId: string, prospectId: string, channel: "sms" | "email") {
  const other =
    channel === "email"
      ? sql`select min(m.created_at) from conversations v join messages m on m.conversation_id = v.id where v.prospect_id = p.id and m.direction = 'inbound' and m.created_at >= p.waiting_since - interval '5 minutes'`
      : sql`select min(x.at) from (
          select y.created_at as at from outbound_replies y where y.prospect_id = p.id and not y.automatic and not y.mine and y.created_at >= p.waiting_since
          union all select m.created_at from conversations v join messages m on m.conversation_id = v.id where v.prospect_id = p.id and v.channel <> 'sms' and m.direction = 'inbound' and m.created_at >= p.waiting_since) x`;
  await tx.execute(sql`update outbound_prospects p set waiting_since = (${other}) where p.id = ${prospectId} and p.organization_id = ${organizationId} and p.waiting_since is not null`);
  await visitorCtx(tx, organizationId).emit({ type: "outbound.stopped", entityType: "outbound_prospect", entityId: prospectId, payload: { prospectId, channel } });
}

/** A text that didn't arrive. Only for the prospect's own number, not for somebody else who works there. */
export async function textFailed(tx: Tx, organizationId: string, messageId: string) {
  const [x] = await tx.execute<{ id: string }>(sql`
    select p.id from messages m join conversations v on v.id = m.conversation_id join outbound_prospects p on p.id = v.prospect_id and p.organization_id = m.organization_id
    where m.id = ${messageId} and m.organization_id = ${organizationId} and m.direction = 'outbound' and right(v.contact_phone, 10) = p.phone`);
  if (x) await visitorCtx(tx, organizationId).emit({ type: "outbound.text_failed", entityType: "outbound_prospect", entityId: x.id, payload: { prospectId: x.id, messageId } });
}

/**
 * Somebody answered them. `at` is when the answer was written, for one that waited to be sent: whatever they wrote
 * after that still needs an answer of its own. `phone` (digits) covers everybody with that number.
 */
export async function answered(tx: Tx, organizationId: string, to: { prospectId?: string | null; phone?: string | null }, at?: Date) {
  const who: SQL[] = [];
  if (to.prospectId) who.push(sql`p.id = ${to.prospectId}`);
  if (to.phone) who.push(sql`p.phone = ${to.phone}`, sql`exists (select 1 from outbound_people e where e.prospect_id = p.id and e.phone = ${to.phone})`);
  if (!who.length) return;
  const when = at ? sql`${at.toISOString()}::timestamptz` : sql`now()`;
  await tx.execute(sql`
    update outbound_prospects p set waiting_since = (select min(x.at) from (
      select m.created_at as at from conversations v join messages m on m.conversation_id = v.id where v.prospect_id = p.id and m.direction = 'inbound' and m.created_at > ${when}
      union all select y.created_at from outbound_replies y where y.prospect_id = p.id and not y.automatic and not y.mine and y.created_at > ${when}) x)
    where p.organization_id = ${organizationId} and p.waiting_since <= ${when} and (${sql.join(who, sql` or `)})`);
}

export const nothingToAnswer = defineCommand({
  name: "outbound.nothingToAnswer",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await getProspect(tx, actor, id);
    await answered(tx, actor.organizationId, { prospectId: id });
  },
});

export type Waiting = { id: string; company: string; since: Date; who: string | null; words: string; channel: "sms" | "email" | "web" | null; conversationId: string | null; owner: string | null };

/**
 * Whoever has waited longest first, with the last thing they wrote. Anybody can put any name on an email, so only
 * people on file go by name.
 */
export async function waitingFor(tx: Tx, organizationId: string, limit = 6): Promise<{ total: number; people: Waiting[] }> {
  const rows = await tx.execute<{ id: string; company: string; since: string; contact: string | null; owner: string | null; total: number; who: string | null; words: string | null; photo: boolean | null; channel: Waiting["channel"]; conversation: string | null }>(sql`
    select p.id, p.company, p.since, p.contact, p.total, u.name as owner, x.who, x.words, x.photo, x.channel, x.conversation
    from (select id, company, waiting_since as since, contact_name as contact, email, owner_id, count(*) over ()::int as total from outbound_prospects
      where organization_id = ${organizationId} and waiting_since is not null order by waiting_since, id limit ${limit}) p
    left join "user" u on u.id = p.owner_id
    left join lateral (select * from (
      (select m.created_at as at, m.body as words, jsonb_array_length(m.media) > 0 as photo, v.channel, v.id as conversation, v.contact_name as who
        from conversations v join messages m on m.conversation_id = v.id where v.prospect_id = p.id and m.direction = 'inbound' order by m.created_at desc limit 1)
      union all
      (select y.created_at, y.body, false, 'email', null,
          case when y.doubtful then coalesce(y.from_name, 'Somebody') || ', sender not confirmed'
            when y.from_email is null or y.from_email = lower(p.email) or exists (select 1 from outbound_people e where e.prospect_id = p.id and lower(e.email) = y.from_email) then y.from_name
            else y.from_email end
        from outbound_replies y where y.prospect_id = p.id and not y.automatic and not y.mine order by y.created_at desc limit 1)) q
      order by q.at desc limit 1) x on true
    order by p.since, p.id`);
  return {
    total: rows[0]?.total ?? 0,
    people: [...rows].map((r) => ({
      id: r.id, company: r.company, since: new Date(r.since), who: r.who ?? r.contact, owner: r.owner, channel: r.channel, conversationId: r.conversation,
      words: r.words?.trim().slice(0, 300) || (r.photo ? "Sent a photo" : ""),
    })),
  };
}
