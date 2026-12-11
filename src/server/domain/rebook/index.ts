import "server-only";
import { z } from "zod";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { customers, organizations } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { forbidden, notFound } from "../_core/errors";
import { LOST_AFTER_DAYS, MAX_CADENCE_DAYS, MIN_CADENCE_DAYS, cadenceDays, defaultRebookDays, dueBucket, type DueBucket, type RebookState } from "@/lib/rebook";

/**
 * "Due for service": customers whose usual time to book has come round, with nothing booked and no service plan.
 * Read-only apart from hiding someone from the list. Nothing here contacts a customer; the page only opens the
 * owner's own phone or email with a message they can change and send themselves.
 */

const DAY = 86_400_000;

export type DueCustomer = {
  id: string;
  name: string;
  firstName: string | null;
  phone: string | null;
  email: string | null;
  smsOptIn: boolean;
  emailOptIn: boolean;
  address: string | null;
  visits: number;
  lastAt: Date;
  lastJobId: string;
  lastTitle: string | null;
  everyDays: number;
  learned: boolean;
  dueAt: Date;
  daysPastDue: number;
  /** Whole months since their last visit, for the message. */
  monthsSince: number;
  bucket: DueBucket;
  avgCents: number;
  lifetimeCents: number;
};

type Row = {
  id: string;
  name: string;
  first_name: string | null;
  phone: string | null;
  email: string | null;
  sms_opt_in: boolean;
  email_opt_in: boolean;
  address: string | null;
  visits: number;
  last_at: string | Date;
  last_job_id: string;
  last_title: string | null;
  gaps: number[] | null;
  avg_cents: number | string | null;
  lifetime_cents: number | string | null;
};

function assertCanSee(actor: Actor) {
  if (!can(actor, "jobs.view") || !can(actor, "customers.view")) throw forbidden();
}

/** Job statuses that mean the customer is already booked. */
const UPCOMING = sql.raw(`('unscheduled','scheduled','en_route','started','rescheduled')`);
/** Plan statuses that take care of the customer's visits (or will, once signed). */
const LIVE_PLAN = sql.raw(`('active','pending_signature')`);

/** Every finished visit, with the days since that customer's visit before it. */
function doneVisits(organizationId: string, customerId?: string) {
  return sql`
    select j.customer_id, j.id, j.title, j.total_cents, j.completed_at,
      (extract(epoch from j.completed_at - lag(j.completed_at) over (partition by j.customer_id order by j.completed_at)) / 86400.0)::float8 as gap
    from jobs j
    where j.organization_id = ${organizationId} and j.deleted_at is null and j.status = 'completed' and j.completed_at is not null
      ${customerId ? sql`and j.customer_id = ${customerId}` : sql``}`;
}

async function orgDefaults(actor: Actor) {
  return query(actor, null, async (tx) => {
    const [o] = await tx
      .select({ industries: organizations.industries, settings: organizations.settings, name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, actor.organizationId));
    return { defaultDays: defaultRebookDays(o?.industries ?? [], o?.settings.rebookDays), savedDays: o?.settings.rebookDays ?? null, business: o?.name ?? "" };
  });
}

/** Everyone due now, overdue, or due in the next month, most valuable first within each group. */
export async function listDueForService(actor: Actor, now = new Date()) {
  assertCanSee(actor);
  const { defaultDays, savedDays, business } = await orgDefaults(actor);
  const rows = await query(actor, "jobs.view", (tx) =>
    tx.execute<Row>(sql`
      with done as (${doneVisits(actor.organizationId)}),
      agg as (
        select customer_id, max(completed_at) as last_at, count(*)::int as visits,
          array_agg(gap) filter (where gap is not null) as gaps,
          avg(total_cents)::float8 as avg_cents, sum(total_cents)::float8 as lifetime_cents
        from done group by customer_id
      ),
      last_job as (
        select distinct on (customer_id) customer_id, id, title from done order by customer_id, completed_at desc
      )
      select c.id, c.display_name as name, c.first_name, c.phone, c.email, c.sms_opt_in, c.email_opt_in,
        a.last_at, a.visits, a.gaps, a.avg_cents, a.lifetime_cents, l.id as last_job_id, l.title as last_title,
        (select concat_ws(', ', ad.line1, ad.city) from addresses ad
          where ad.customer_id = c.id and ad.deleted_at is null order by ad.is_primary desc, ad.created_at limit 1) as address
      from agg a
      join customers c on c.id = a.customer_id
      join last_job l on l.customer_id = a.customer_id
      where c.organization_id = ${actor.organizationId} and c.deleted_at is null and c.merged_into_id is null and c.archived_at is null
        and (c.rebook_hidden_until is null or c.rebook_hidden_until <= ${now.toISOString()}::timestamptz)
        and a.last_at >= ${new Date(now.getTime() - LOST_AFTER_DAYS * DAY).toISOString()}::timestamptz
        and not exists (select 1 from jobs u where u.customer_id = c.id and u.deleted_at is null and u.status in ${UPCOMING})
        and not exists (select 1 from service_plans p where p.customer_id = c.id and p.deleted_at is null and p.status in ${LIVE_PLAN})
    `),
  );
  const list: DueCustomer[] = [];
  for (const r of rows) {
    const lastAt = new Date(r.last_at);
    const { days, learned } = cadenceDays((r.gaps ?? []).map(Number), defaultDays);
    const dueAt = new Date(lastAt.getTime() + days * DAY);
    const daysPastDue = Math.floor((now.getTime() - dueAt.getTime()) / DAY);
    const bucket = dueBucket(daysPastDue);
    if (!bucket) continue;
    list.push({
      id: r.id,
      name: r.name,
      firstName: r.first_name,
      phone: r.phone,
      email: r.email,
      smsOptIn: r.sms_opt_in,
      emailOptIn: r.email_opt_in,
      address: r.address,
      visits: Number(r.visits),
      lastAt,
      lastJobId: r.last_job_id,
      lastTitle: r.last_title,
      everyDays: days,
      learned,
      dueAt,
      daysPastDue,
      monthsSince: Math.max(0, Math.round((now.getTime() - lastAt.getTime()) / (30.44 * DAY))),
      bucket,
      avgCents: Math.round(Number(r.avg_cents ?? 0)),
      lifetimeCents: Math.round(Number(r.lifetime_cents ?? 0)),
    });
  }
  list.sort((a, b) => b.avgCents - a.avgCents || b.daysPastDue - a.daysPastDue);
  const of = (k: DueBucket) => list.filter((c) => c.bucket === k);
  const sum = (xs: DueCustomer[]) => xs.reduce((s, c) => s + c.avgCents, 0);
  const due = of("due");
  const overdue = of("overdue");
  const soon = of("soon");
  return {
    business,
    defaultDays,
    savedDays,
    groups: { due, overdue, soon },
    /** What the due and overdue customers usually spend: the work waiting to be booked. */
    waitingCents: sum(due) + sum(overdue),
    soonCents: sum(soon),
    count: due.length + overdue.length,
  };
}

/** The dashboard's headline: how many are due or overdue and what their work is usually worth. */
export async function dueForServiceSummary(actor: Actor) {
  if (!can(actor, "jobs.view") || !can(actor, "customers.view")) return null;
  const d = await listDueForService(actor);
  return { count: d.count, waitingCents: d.waitingCents, soon: d.groups.soon.length };
}

type OneRow = {
  hidden_until: string | Date | null;
  visits: number;
  last_at: string | Date | null;
  gaps: number[] | null;
  last_job_id: string | null;
  next_job_id: string | null;
  next_at: string | Date | null;
  on_plan: boolean;
};

/**
 * One customer's place in the rebooking cycle, for their page: booked, on a plan, hidden from the list, or when
 * they're next due. Null when the person can't see jobs and customers, the customer is archived, or there's no
 * finished visit to go on yet. Read-only.
 */
export async function customerRebook(actor: Actor, customerId: string, now = new Date()): Promise<RebookState | null> {
  if (!can(actor, "jobs.view") || !can(actor, "customers.view")) return null;
  if (!z.uuid().safeParse(customerId).success) return null;
  const { defaultDays } = await orgDefaults(actor);
  const rows = await query(actor, "jobs.view", (tx) =>
    tx.execute<OneRow>(sql`
      with done as (${doneVisits(actor.organizationId, customerId)})
      select c.rebook_hidden_until as hidden_until, d.visits, d.last_at, d.gaps, l.id as last_job_id,
        n.id as next_job_id, n.starts_at as next_at,
        exists (select 1 from service_plans p where p.customer_id = c.id and p.deleted_at is null and p.status in ${LIVE_PLAN}) as on_plan
      from customers c
      cross join lateral (select count(*)::int as visits, max(completed_at) as last_at,
        array_agg(gap) filter (where gap is not null) as gaps from done) d
      left join lateral (select id from done order by completed_at desc limit 1) l on true
      left join lateral (select u.id, u.starts_at from jobs u where u.customer_id = c.id and u.deleted_at is null and u.status in ${UPCOMING}
        order by u.starts_at asc nulls last limit 1) n on true
      where c.id = ${customerId} and c.organization_id = ${actor.organizationId}
        and c.deleted_at is null and c.merged_into_id is null and c.archived_at is null
    `),
  );
  const r = rows[0];
  if (!r || !r.last_at || !r.last_job_id || Number(r.visits) === 0) return null;
  const lastAt = new Date(r.last_at);
  const { days, learned } = cadenceDays((r.gaps ?? []).map(Number), defaultDays);
  const dueAt = new Date(lastAt.getTime() + days * DAY);
  const daysPastDue = Math.floor((now.getTime() - dueAt.getTime()) / DAY);
  const hidden = r.hidden_until ? new Date(r.hidden_until) : null;
  const hiddenUntil = hidden && hidden > now ? hidden : null;
  return {
    visits: Number(r.visits),
    lastAt,
    lastJobId: r.last_job_id,
    everyDays: days,
    learned,
    dueAt,
    daysPastDue,
    bucket: dueBucket(daysPastDue),
    lost: lastAt.getTime() < now.getTime() - LOST_AFTER_DAYS * DAY,
    next: r.next_job_id ? { jobId: r.next_job_id, at: r.next_at ? new Date(r.next_at) : null } : null,
    onPlan: !!r.on_plan,
    hiddenUntil,
    neverBack: isNeverBack(hiddenUntil),
  };
}

/** Customers hidden from the list (snoozed or not coming back), soonest back first. */
export async function listHiddenFromDue(actor: Actor, now = new Date()) {
  assertCanSee(actor);
  return query(actor, "customers.view", (tx) =>
    tx
      .select({ id: customers.id, name: customers.displayName, until: customers.rebookHiddenUntil })
      .from(customers)
      .where(and(eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt), gt(customers.rebookHiddenUntil, now)))
      .orderBy(customers.rebookHiddenUntil)
      .limit(200),
  );
}

/** "Not coming back" is stored as a hide date far in the future, so it can be undone like a snooze. */
export const NEVER_BACK_YEARS = 100;
export const isNeverBack = (until: Date | null) => !!until && until.getTime() - Date.now() > 50 * 365 * DAY;

export const hideFromDue = defineCommand({
  name: "rebook.hide",
  permission: "customers.edit",
  input: z.object({ customerId: z.uuid(), months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal("never")]) }),
  run: async ({ tx, actor }, v) => {
    const until = new Date();
    if (v.months === "never") until.setFullYear(until.getFullYear() + NEVER_BACK_YEARS);
    else until.setMonth(until.getMonth() + v.months);
    const [c] = await tx
      .update(customers)
      .set({ rebookHiddenUntil: until })
      .where(and(eq(customers.id, v.customerId), eq(customers.organizationId, actor.organizationId)))
      .returning({ name: customers.displayName });
    if (!c) throw notFound("Customer");
    return { name: c.name, until };
  },
});

export const showInDue = defineCommand({
  name: "rebook.show",
  permission: "customers.edit",
  input: z.object({ customerId: z.uuid() }),
  run: async ({ tx, actor }, v) => {
    const [c] = await tx
      .update(customers)
      .set({ rebookHiddenUntil: null })
      .where(and(eq(customers.id, v.customerId), eq(customers.organizationId, actor.organizationId)))
      .returning({ name: customers.displayName });
    if (!c) throw notFound("Customer");
    return { name: c.name };
  },
});

export const setRebookDefault = defineCommand({
  name: "rebook.setDefault",
  permission: "settings.manage",
  input: z.object({ days: z.coerce.number().int().min(MIN_CADENCE_DAYS).max(MAX_CADENCE_DAYS) }),
  run: async ({ tx, actor }, v) => {
    await tx
      .update(organizations)
      .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ rebookDays: v.days })}::jsonb` })
      .where(eq(organizations.id, actor.organizationId));
    return { days: v.days };
  },
});
