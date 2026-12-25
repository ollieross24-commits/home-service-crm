import "server-only";
import { TZDate } from "@date-fns/tz";
import { addDays, format, startOfDay } from "date-fns";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { CONNECT_OUTCOMES } from "@/lib/outbound";
import { bucketsOf, type ReportDays } from "@/lib/outbound-reports";
import { can, type Actor } from "../_core/actor";
import { countingEverybody } from "../_core/command";
import { agencyQuery } from "./gate";

/** The numbers behind outbound. Everything is counted from what was logged, for the days asked and the same stretch before. */

const list = (xs: readonly string[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);
const all = async <T extends Record<string, unknown>>(tx: Tx, q: SQL) => [...(await tx.execute<T>(q))];

/**
 * How far a prospect got: 0 added, 1 contacted, 2 talked, 3 meeting, 4 proposal, 5 won. Reaching a later step counts
 * for every step before it, so the steps can only go down.
 */
const LEVEL = sql`case
  when exists (select 1 from outbound_deals d where d.prospect_id = p.id and d.status = 'won') then 5
  when exists (select 1 from outbound_proposals r where r.prospect_id = p.id and r.sent_at is not null) or exists (select 1 from outbound_deals d join outbound_stages s on s.id = d.stage_id where d.prospect_id = p.id and s.role = 'proposal') then 4
  when exists (select 1 from outbound_bookings b where b.prospect_id = p.id and b.status not in ('blocked', 'held', 'lapsed')) or exists (select 1 from outbound_calls c where c.prospect_id = p.id and c.outcome = 'meeting') or exists (select 1 from outbound_deals d join outbound_stages s on s.id = d.stage_id where d.prospect_id = p.id and s.role = 'meeting') then 3
  when exists (select 1 from outbound_calls c where c.prospect_id = p.id and c.outcome in (${list(CONNECT_OUTCOMES)})) or exists (select 1 from conversations v join messages m on m.conversation_id = v.id where v.prospect_id = p.id and m.direction = 'inbound') or exists (select 1 from outbound_replies y where y.prospect_id = p.id and not y.automatic and not y.mine) then 2
  when exists (select 1 from outbound_calls c where c.prospect_id = p.id) or exists (select 1 from outbound_messages m where m.prospect_id = p.id and m.status = 'sent') then 1
  else 0 end`;
const WON = (col: SQL) => sql`(select coalesce(sum(${col}), 0) from outbound_deals d where d.prospect_id = p.id and d.status = 'won')`;

const ts = (d: Date) => sql`${new Date(d.getTime()).toISOString()}::timestamptz`;
const dayOf = (col: SQL, tz: string) => sql`to_char(${col} at time zone ${tz}, 'YYYY-MM-DD')`;
/** A meeting can be logged on a call and booked in the calendar. The same person on the same day is one meeting. */
const meetingsOf = (org: string) => sql`(select c.prospect_id, c.created_at, c.user_id as who from outbound_calls c where c.organization_id = ${org} and c.outcome = 'meeting' union all select b.prospect_id, b.created_at, b.host_id from outbound_bookings b where b.organization_id = ${org} and b.status not in ('blocked', 'held', 'lapsed') and b.prospect_id is not null) x`;

/** What each person did between two moments. Only people who did something are in it. */
export function teamNumbers(tx: Tx, o: { org: string; tz: string; from: Date; to: Date; who?: string | null }) {
  const within = (col: SQL) => sql`${col} >= ${ts(o.from)} and ${col} < ${ts(o.to)}`;
  return all<{ id: string; name: string; calls: number; reached: number; meetings: number; won: number; monthly: number }>(tx, sql`
    with c as (select user_id as who, count(*)::int as calls, count(*) filter (where outcome in (${list(CONNECT_OUTCOMES)}))::int as reached from outbound_calls where organization_id = ${o.org} and ${within(sql`created_at`)} group by 1),
    m as (select x.who, count(distinct (x.prospect_id, ${dayOf(sql`x.created_at`, o.tz)}))::int as meetings from ${meetingsOf(o.org)} where ${within(sql`x.created_at`)} group by 1),
    w as (select owner_id as who, count(*)::int as won, sum(monthly_cents)::float8 as monthly from outbound_deals where organization_id = ${o.org} and status = 'won' and ${within(sql`closed_at`)} group by 1)
    select u.id, u.name, coalesce(c.calls, 0) as calls, coalesce(c.reached, 0) as reached, coalesce(m.meetings, 0) as meetings, coalesce(w.won, 0) as won, coalesce(w.monthly, 0) as monthly
    from "user" u left join c on c.who = u.id left join m on m.who = u.id left join w on w.who = u.id
    where (c.who is not null or m.who is not null or w.who is not null)${o.who ? sql` and u.id = ${o.who}` : sql``} order by monthly desc, meetings desc, calls desc limit 50`);
}

/** `lastDay` is the last day counted, today unless said otherwise. */
export const outboundReport = (actor: Actor, days: ReportDays, who: string | null, lastDay = new Date()) =>
  agencyQuery(actor, "leads.view", (tx) => countingEverybody(tx, actor, async () => {
    const org = actor.organizationId;
    const tz = actor.timezone;
    // Everyone's numbers are for people who may see reports. A caller sees their own, also for prospects somebody else has now.
    const mine = !can(actor, "reports.view") ? actor.userId ?? "none" : who && z.uuid().safeParse(who).success ? who : null;
    const tomorrow = addDays(startOfDay(new TZDate(lastDay.getTime(), tz)), 1);
    const from = addDays(tomorrow, -days);
    const before = addDays(from, -days);
    const within = (col: SQL, a = from) => sql`${col} >= ${ts(a)} and ${col} < ${ts(tomorrow)}`;
    const by = (col: SQL) => (mine ? sql` and ${col} = ${mine}` : sql``);
    const day = (col: SQL) => dayOf(col, tz);
    const meetings = meetingsOf(org);

    const calls = await all<{ day: string; n: number; reached: number }>(tx, sql`select ${day(sql`c.created_at`)} as day, count(*)::int as n, count(*) filter (where c.outcome in (${list(CONNECT_OUTCOMES)}))::int as reached from outbound_calls c where c.organization_id = ${org} and ${within(sql`c.created_at`, before)}${by(sql`c.user_id`)} group by 1`);
    const met = await all<{ day: string; n: number }>(tx, sql`select ${day(sql`x.created_at`)} as day, count(distinct x.prospect_id)::int as n from ${meetings} where ${within(sql`x.created_at`, before)}${by(sql`x.who`)} group by 1`);
    const added = await all<{ day: string; n: number }>(tx, sql`select ${day(sql`p.created_at`)} as day, count(*)::int as n from outbound_prospects p where p.organization_id = ${org} and ${within(sql`p.created_at`, before)}${by(sql`p.owner_id`)} group by 1`);
    const won = await all<{ day: string; n: number; monthly: number; setup: number }>(tx, sql`select ${day(sql`d.closed_at`)} as day, count(*)::int as n, sum(d.monthly_cents)::float8 as monthly, sum(d.setup_fee_cents)::float8 as setup from outbound_deals d where d.organization_id = ${org} and d.status = 'won' and ${within(sql`d.closed_at`, before)}${by(sql`d.owner_id`)} group by 1`);

    const sum = <T extends { day: string }>(rows: T[], get: (r: T) => number, a: string, b: string) => rows.reduce((s, r) => (r.day >= a && r.day < b ? s + Number(get(r)) : s), 0);
    const d = (x: Date) => format(x, "yyyy-MM-dd");
    const total = (a: string, b: string) => ({
      calls: sum(calls, (r) => r.n, a, b), reached: sum(calls, (r) => r.reached, a, b), meetings: sum(met, (r) => r.n, a, b), added: sum(added, (r) => r.n, a, b),
      won: sum(won, (r) => r.n, a, b), monthly: sum(won, (r) => r.monthly, a, b), setup: sum(won, (r) => r.setup, a, b),
    });
    const buckets = bucketsOf(d(from), days).map((b) => ({ key: b.from, to: b.to, ...total(b.from, b.to) }));

    const cohort = await all<{ source: string; level: number; n: number; monthly: number }>(tx, sql`select coalesce(nullif(trim(q.source), ''), 'Added by hand') as source, q.level, count(*)::int as n, sum(q.monthly)::float8 as monthly from (select p.source, ${LEVEL} as level, ${WON(sql`d.monthly_cents`)} as monthly from outbound_prospects p where p.organization_id = ${org} and ${within(sql`p.created_at`)}${by(sql`p.owner_id`)}) q group by 1, 2`);
    const steps = [0, 1, 2, 3, 4, 5].map((l) => cohort.filter((c) => c.level >= l).reduce((s, c) => s + c.n, 0));
    const names = [...new Set(cohort.map((c) => c.source))];
    const sources = names
      .map((name) => {
        const rows = cohort.filter((c) => c.source === name);
        const n = (l: number) => rows.filter((r) => r.level >= l).reduce((s, r) => s + r.n, 0);
        return { name, prospects: n(0), meetings: n(3), won: n(5), monthly: rows.reduce((s, r) => s + Number(r.monthly), 0) };
      })
      .sort((a, b) => b.monthly - a.monthly || b.meetings - a.meetings || b.prospects - a.prospects);

    const ads = await all<{ source: string; campaign: string; people: number; meetings: number; won: number; monthly: number }>(tx, sql`select q.source, q.campaign, count(*)::int as people, count(*) filter (where q.level >= 3)::int as meetings, count(*) filter (where q.level >= 5)::int as won, sum(q.monthly)::float8 as monthly from (select distinct on (s.prospect_id, s.came_from->>'source', s.came_from->>'campaign') coalesce(s.came_from->>'source', '') as source, coalesce(s.came_from->>'campaign', '') as campaign, ${LEVEL} as level, ${WON(sql`d.monthly_cents`)} as monthly from outbound_submissions s join outbound_prospects p on p.id = s.prospect_id where s.organization_id = ${org} and ${within(sql`s.created_at`)}${by(sql`p.owner_id`)} and coalesce(s.came_from->>'source', s.came_from->>'campaign') is not null) q group by 1, 2 order by monthly desc, meetings desc, people desc limit 12`);

    const team = await teamNumbers(tx, { org, tz, from, to: tomorrow, who: mine });

    const outcomes = await all<{ outcome: string; n: number }>(tx, sql`select outcome, count(*)::int as n from outbound_calls where organization_id = ${org} and ${within(sql`created_at`)}${by(sql`user_id`)} group by 1`);
    const messages = await all<{ source: string; channel: string; sent: number; problems: number; opened: number; tapped: number; answered: number }>(tx, sql`select source, channel, count(*)::int as sent, count(*) filter (where problem is not null)::int as problems, count(*) filter (where opened_at is not null)::int as opened, count(*) filter (where clicked_at is not null)::int as tapped, count(*) filter (where exists (select 1 from outbound_replies y where y.message_id = outbound_messages.id and not y.automatic and not y.mine))::int as answered from outbound_messages where organization_id = ${org} and status = 'sent' and ${within(sql`sent_at`)}${by(sql`user_id`)} group by 1, 2 order by sent desc`);
    const [replies] = await all<{ n: number }>(tx, sql`select count(*)::int as n from messages m join conversations v on v.id = m.conversation_id join outbound_prospects p on p.id = v.prospect_id where v.organization_id = ${org} and m.direction = 'inbound' and ${within(sql`m.created_at`)}${by(sql`p.owner_id`)}`);
    const [mailed] = await all<{ n: number }>(tx, sql`select count(*)::int as n from outbound_replies y join outbound_prospects p on p.id = y.prospect_id where y.organization_id = ${org} and not y.automatic and not y.mine and ${within(sql`y.created_at`)}${by(sql`p.owner_id`)}`);
    const bookings = await all<{ status: string; n: number }>(tx, sql`select status, count(*)::int as n from outbound_bookings where organization_id = ${org} and status not in ('blocked', 'held', 'lapsed') and prospect_id is not null and ${within(sql`starts_at`)}${by(sql`host_id`)} group by 1`);
    const lost = await all<{ reason: string; n: number }>(tx, sql`select coalesce(nullif(trim(lost_reason), ''), 'No reason given') as reason, count(*)::int as n from outbound_deals where organization_id = ${org} and status = 'lost' and ${within(sql`closed_at`)}${by(sql`owner_id`)} group by 1 order by n desc limit 8`);
    const pages = mine
      ? []
      : await all<{ id: string; name: string; views: number; answers: number }>(tx, sql`select g.id, g.name, (select coalesce(sum(d.views), 0)::int from outbound_page_days d where d.page_id = g.id and d.day >= ${d(from)}::date) as views, (select count(*)::int from outbound_submissions s where s.page_id = g.id and ${within(sql`s.created_at`)}) as answers from outbound_pages g where g.organization_id = ${org} order by views desc, answers desc limit 10`);
    const [speed] = await all<{ days: number | null }>(tx, sql`select percentile_cont(0.5) within group (order by extract(epoch from d.closed_at - p.created_at) / 86400) as days from outbound_deals d join outbound_prospects p on p.id = d.prospect_id where d.organization_id = ${org} and d.status = 'won' and ${within(sql`d.closed_at`)}${by(sql`d.owner_id`)}`);

    const n = (s: string) => bookings.find((b) => b.status === s)?.n ?? 0;
    return {
      from: d(from), to: d(addDays(tomorrow, -1)),
      now: total(d(from), d(tomorrow)), before: total(d(before), d(from)), buckets,
      steps, sources, ads, team: team.map((t) => ({ ...t, monthly: Number(t.monthly) })), outcomes, messages, replies: (replies?.n ?? 0) + (mailed?.n ?? 0), lost,
      pages: pages.filter((p) => p.views || p.answers),
      meetings: { showed: n("done"), missed: n("no_show"), canceled: n("canceled"), ahead: n("booked") },
      daysToWin: speed?.days == null ? null : Math.max(0, Math.round(Number(speed.days))),
    };
  }));
export type OutboundReport = Awaited<ReturnType<typeof outboundReport>>;
