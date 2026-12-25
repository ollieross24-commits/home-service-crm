import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { affiliateCommissions, affiliatePrograms, affiliateReferrals, clientAccounts, organizations } from "@/server/db/schema";
import { billingProvider, billingReady, type MoneyBack, type PaidInvoice } from "@/server/integrations/billing";
import { afterRefund, commissionOn } from "@/lib/affiliates";

const C = affiliateCommissions;
const R = affiliateReferrals;
const DAY = 86400_000;
/** How far back each check looks. Long enough that a missed week, or a late refund, is still picked up. */
const LOOK_BACK = 120 * DAY;

/** Everything that changes who is owed what takes this first, so a payout can't race a refund. */
export const lockCommissions = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('affiliate_commissions'))`);

/**
 * Turns what referred clients paid into commission, and takes it back when they were refunded. It reads Stripe's list
 * of paid bills instead of waiting for messages, so nothing is lost if a message is, and running it twice changes
 * nothing.
 */
export async function syncCommissions(now = new Date()): Promise<{ added: number; reduced: number } | null> {
  const p = billingProvider();
  if (!p.listPaidInvoices || !(await billingReady())) return null;
  const refs = await systemDb()
    .select({ r: R, customerId: organizations.billingCustomerId, holdDays: affiliatePrograms.holdDays })
    .from(R)
    .innerJoin(clientAccounts, eq(clientAccounts.id, R.clientAccountId))
    .innerJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId))
    .innerJoin(affiliatePrograms, eq(affiliatePrograms.organizationId, R.organizationId))
    .where(isNotNull(organizations.billingCustomerId));
  if (!refs.length) return { added: 0, reduced: 0 };
  const since = new Date(now.getTime() - LOOK_BACK);
  const [bills, back] = await Promise.all([p.listPaidInvoices(since, { payments: true }), p.listMoneyBack?.(since) ?? Promise.resolve([])]);
  return systemDb().transaction(async (tx) => {
    await lockCommissions(tx as unknown as Tx);
    const added = await addNew(tx as unknown as Tx, refs, bills);
    return { added, reduced: await takeBack(tx as unknown as Tx, back, now) };
  });
}

async function addNew(tx: Tx, refs: { r: typeof R.$inferSelect; customerId: string | null; holdDays: number }[], bills: PaidInvoice[]) {
  let added = 0;
  const byCustomer = Map.groupBy(bills.filter((b) => b.customerId && b.currency.toLowerCase() === "cad"), (b) => b.customerId!);
  for (const { r, customerId, holdDays } of refs) {
    const theirs = (byCustomer.get(customerId!) ?? []).filter((b) => b.paidAt >= r.createdAt && (!r.endedAt || b.paidAt < r.endedAt)).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    if (!theirs.length) continue;
    const seen = new Set((await tx.select({ id: C.invoiceId }).from(C).where(and(eq(C.referralId, r.id), eq(C.kind, "payment")))).map((x) => x.id));
    for (const b of theirs) {
      if (seen.has(b.id)) continue;
      const paid = b.beforeTaxCents ?? b.amountCents;
      const cents = commissionOn(r.terms, paid, seen.size + 1);
      if (cents <= 0) continue;
      const [row] = await tx
        .insert(C)
        .values({ organizationId: r.organizationId, affiliateId: r.affiliateId, referralId: r.id, invoiceId: b.id, kind: "payment", paymentRefs: b.paymentRefs ?? [], paidCents: paid, grossCents: b.amountCents, fullCents: cents, cents, earnedAt: b.paidAt, availableAt: new Date(b.paidAt.getTime() + holdDays * DAY) })
        .onConflictDoNothing()
        .returning({ id: C.id });
      seen.add(b.id);
      if (row) added++;
    }
  }
  return added;
}

/** Not paid out yet: the commission shrinks. Already paid out: the difference comes off the next payout. */
async function takeBack(tx: Tx, back: MoneyBack[], now: Date) {
  const refunded = new Map<string, number>();
  for (const b of back) refunded.set(b.paymentRef, (refunded.get(b.paymentRef) ?? 0) + b.cents);
  if (!refunded.size) return 0;
  const refs = sql`array[${sql.join([...refunded.keys()].map((k) => sql`${k}`), sql`, `)}]::text[]`;
  const rows = await tx.select().from(C).where(and(eq(C.kind, "payment"), isNull(C.voidedAt), sql`${C.paymentRefs} && ${refs}`));
  let reduced = 0;
  for (const c of rows) {
    const gone = Math.min(c.grossCents, c.paymentRefs.reduce((n, k) => n + (refunded.get(k) ?? 0), 0));
    if (gone <= c.refundedCents) continue;
    const target = afterRefund(c.fullCents, c.grossCents, gone);
    // Taken off earlier, while this was paid out. Still counts if that payout was undone since.
    const [{ taken }] = await tx.select({ taken: sql<number>`coalesce(sum(${C.cents}), 0)::int` }).from(C).where(and(eq(C.invoiceId, c.invoiceId!), eq(C.kind, "refund"), isNull(C.voidedAt)));
    if (!c.payoutId) {
      await tx.update(C).set({ refundedCents: gone, cents: target - taken, note: target === 0 ? "Refunded" : "Partly refunded" }).where(eq(C.id, c.id));
    } else {
      const more = target - (c.cents + taken);
      await tx.update(C).set({ refundedCents: gone }).where(eq(C.id, c.id));
      if (more < 0) await tx.insert(C).values({ organizationId: c.organizationId, affiliateId: c.affiliateId, referralId: c.referralId, invoiceId: c.invoiceId, kind: "refund", note: "The client was refunded after this was paid out", fullCents: more, cents: more, earnedAt: now, availableAt: now });
    }
    reduced++;
  }
  return reduced;
}
