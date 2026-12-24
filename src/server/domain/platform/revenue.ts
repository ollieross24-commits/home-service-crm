import "server-only";
import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { clientAccounts, organizations, platformMrrSnapshots } from "@/server/db/schema";
import { billingProvider, billingReady, type PaidInvoice } from "@/server/integrations/billing";
import { SQUALL_PLANS, planFor } from "@/lib/squall-plans";
import type { Actor } from "../_core/actor";
import { requireStaff } from ".";

/**
 * Squall's own revenue for the admin console.
 * - MRR: what paying businesses (active, or past due and still subscribed) are billed each month for their plan,
 *   after any discount that's still running. ARR is MRR × 12.
 * - Income: what Stripe actually collected on subscription invoices, before Stripe's fees.
 * MRR is saved once a day (daily cron, and whenever the page is opened), so its history starts when this shipped.
 */

const real = sql`coalesce(${organizations.settings}->>'demo', 'false') <> 'true'`;
const activePeople = sql<number>`(select count(*) from memberships m where m.organization_id = "organizations"."id" and m.status = 'active')::int`;

export async function currentMrr(now = new Date()) {
  const rows = await systemDb()
    .select({
      id: organizations.id,
      name: organizations.name,
      status: organizations.billingStatus,
      industries: organizations.industries,
      chosenPlan: sql<string | null>`${organizations.settings}->>'plan'`,
      discount: organizations.discountPercent,
      until: organizations.discountUntil,
      trialEndsAt: organizations.trialEndsAt,
      customerId: organizations.billingCustomerId,
      people: activePeople,
      clientCents: clientAccounts.priceCents,
    })
    .from(organizations)
    .leftJoin(clientAccounts, eq(clientAccounts.clientOrgId, organizations.id))
    .where(and(real, isNull(organizations.deletedAt), inArray(organizations.billingStatus, ["active", "past_due", "trialing"])));
  const byPlan = new Map<string, { key: string; name: string; price: number | null; count: number; mrrCents: number }>(SQUALL_PLANS.map((p) => [p.key, { key: p.key, name: p.name, price: p.cents, count: 0, mrrCents: 0 }]));
  // Clients on an agency's own plans each have their own price.
  if (rows.some((o) => o.clientCents !== null)) byPlan.set("client", { key: "client", name: "Client plans", price: null, count: 0, mrrCents: 0 });
  let mrrCents = 0;
  let discountCents = 0;
  let paying = 0;
  let pipelineCents = 0;
  let trialing = 0;
  let pastDue = 0;
  for (const o of rows) {
    const plan = o.clientCents !== null ? { key: "client", cents: o.clientCents } : planFor(o.industries, o.people, o.chosenPlan);
    if (o.status === "trialing") {
      if (!o.trialEndsAt || o.trialEndsAt > now) {
        trialing++;
        pipelineCents += plan.cents;
      }
      continue;
    }
    const off = o.discount && (!o.until || o.until > now) ? o.discount : 0;
    const billed = Math.round((plan.cents * (100 - off)) / 100);
    paying++;
    if (o.status === "past_due") pastDue++;
    mrrCents += billed;
    discountCents += plan.cents - billed;
    const p = byPlan.get(plan.key)!;
    p.count++;
    p.mrrCents += billed;
  }
  return { mrrCents, arrCents: mrrCents * 12, paying, pastDue, trialing, pipelineCents, discountCents, arpaCents: paying ? Math.round(mrrCents / paying) : 0, byPlan: [...byPlan.values()] };
}

/** Saves today's MRR (once per day; later calls the same day update it). */
export async function recordMrrSnapshot(now = new Date()) {
  const m = await currentMrr(now);
  const day = now.toISOString().slice(0, 10);
  await systemDb()
    .insert(platformMrrSnapshots)
    .values({ day, mrrCents: m.mrrCents, paying: m.paying, trialing: m.trialing })
    .onConflictDoUpdate({ target: platformMrrSnapshots.day, set: { mrrCents: m.mrrCents, paying: m.paying, trialing: m.trialing } });
  return m;
}

// Stripe is asked at most every 10 minutes; the page stays quick and Stripe's rate limits stay clear.
let invoiceCache: { at: number; since: number; rows: PaidInvoice[] } | null = null;

async function paidInvoices(since: Date): Promise<{ rows: PaidInvoice[]; available: boolean; error: string | null }> {
  const p = billingProvider();
  if (!p.listPaidInvoices || !(await billingReady())) return { rows: [], available: false, error: null };
  if (invoiceCache && Date.now() - invoiceCache.at < 10 * 60_000 && invoiceCache.since <= since.getTime()) return { rows: invoiceCache.rows.filter((r) => r.paidAt >= since), available: true, error: null };
  try {
    const rows = await p.listPaidInvoices(since);
    invoiceCache = { at: Date.now(), since: since.getTime(), rows };
    return { rows, available: true, error: null };
  } catch (e) {
    console.error("listing Stripe invoices failed", e);
    return { rows: [], available: true, error: "Couldn't reach Stripe just now. Income shows again on the next try." };
  }
}

export function resetRevenueCacheForTests() {
  invoiceCache = null;
}

const monthKey = (d: Date) => d.toISOString().slice(0, 7);

export async function revenueReport(actor: Pick<Actor, "userId">, now = new Date()) {
  await requireStaff(actor);
  const mrr = await recordMrrSnapshot(now);

  // The last 12 calendar months, this one included.
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const months = Array.from({ length: 12 }, (_, i) => monthKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1))));
  const inv = await paidInvoices(start);
  const byMonth = new Map(months.map((m) => [m, 0]));
  const byCustomer = new Map<string, number>();
  for (const r of inv.rows) {
    const k = monthKey(r.paidAt);
    if (byMonth.has(k)) byMonth.set(k, byMonth.get(k)! + r.amountCents);
    if (r.customerId) byCustomer.set(r.customerId, (byCustomer.get(r.customerId) ?? 0) + r.amountCents);
  }
  const income = months.map((m) => ({ month: m, cents: byMonth.get(m)! }));
  const thisMonth = income[11].cents;
  const lastMonth = income[10].cents;
  const yearStart = `${now.getUTCFullYear()}-01`;
  const ytd = income.filter((m) => m.month >= yearStart).reduce((a, m) => a + m.cents, 0);
  const last12 = income.reduce((a, m) => a + m.cents, 0);

  // Who paid the most over the last 12 months.
  const ids = [...byCustomer.keys()];
  const names = ids.length
    ? await systemDb().select({ id: organizations.id, name: organizations.name, customerId: organizations.billingCustomerId }).from(organizations).where(inArray(organizations.billingCustomerId, ids))
    : [];
  const nameOf = new Map(names.map((n) => [n.customerId!, n]));
  const top = [...byCustomer.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([customerId, cents]) => ({ id: nameOf.get(customerId)?.id ?? null, name: nameOf.get(customerId)?.name ?? "A business that's since been removed", cents }));

  const history = await systemDb()
    .select({ day: platformMrrSnapshots.day, mrrCents: platformMrrSnapshots.mrrCents, paying: platformMrrSnapshots.paying })
    .from(platformMrrSnapshots)
    .where(gte(platformMrrSnapshots.day, new Date(now.getTime() - 365 * 86400_000).toISOString().slice(0, 10)))
    .orderBy(asc(platformMrrSnapshots.day));
  const monthAgo = history.find((h) => h.day >= new Date(now.getTime() - 30 * 86400_000).toISOString().slice(0, 10));
  const mrrChange = monthAgo && monthAgo.day < now.toISOString().slice(0, 10) ? { cents: mrr.mrrCents - monthAgo.mrrCents, since: monthAgo.day } : null;

  return { mrr, income, thisMonth, lastMonth, ytd, last12, top, history, mrrChange, stripe: { available: inv.available, error: inv.error } };
}
