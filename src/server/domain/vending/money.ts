import "server-only";
import { z } from "zod";
import { and, desc, eq, gte, lte, ne, sql } from "drizzle-orm";
import { differenceInCalendarMonths, parseISO } from "date-fns";
import type { Tx } from "@/server/db/client";
import { customers, hostPayouts, vendingMachines, vendingSites } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { moneyInput, optText } from "../_core/schemas";
import { post } from "../ledger";
import { createInvoice } from "../invoices";
import { includedTax, vendingTaxBps } from "./catalog";

// ---------- Host payouts ----------

export type PayoutCalc = { grossCents: number; feesCents: number; taxCents: number; productCostCents: number; netCents: number; amountCents: number; months: number; machines: number; basis: string };

/** Months covered, counting partial months as whole ones (e.g. Jan 1–Mar 31 = 3). */
const monthsIn = (start: string, end: string) => differenceInCalendarMonths(parseISO(end), parseISO(start)) + 1;

/**
 * What a host earned for a period. Revenue is everything recorded for machines while they sat at this location
 * (cash at visits, card deposits, rentals) with period end inside the range. Prices include HST, which is never shared.
 *   percent of sales: (gross − HST) × %
 *   percent of profit: (gross − HST − processing fees − product cost) × %, not below 0
 *   flat monthly rent: amount × months
 */
export async function calcPayout(tx: Tx, organizationId: string, site: typeof vendingSites.$inferSelect, start: string, end: string): Promise<PayoutCalc> {
  const [rev] = await tx.execute<{ gross: number; fees: number; machines: number }>(sql`
    select coalesce(sum(gross_cents),0)::bigint as gross, coalesce(sum(fees_cents),0)::bigint as fees, count(distinct machine_id)::int as machines
    from machine_revenue where organization_id = ${organizationId} and site_id = ${site.id} and period_end between ${start} and ${end}`);
  const [cost] = await tx.execute<{ cogs: number }>(sql`
    select coalesce(sum(cost_of_sold_cents),0)::bigint as cogs from machine_visits
    where organization_id = ${organizationId} and site_id = ${site.id} and visited_at::date between ${start} and ${end}`);
  const gross = Number(rev.gross);
  const fees = Number(rev.fees);
  const tax = includedTax(gross, await vendingTaxBps(tx, organizationId));
  const productCost = Number(cost.cogs);
  const net = gross - tax - fees - productCost;
  const months = monthsIn(start, end);
  const pct = site.commissionBps / 10000;
  let amount = 0;
  let basis = "No commission";
  if (site.commissionType === "percent_gross") {
    amount = Math.round((gross - tax) * pct);
    basis = `${site.commissionBps / 100}% of sales before tax`;
  } else if (site.commissionType === "percent_net") {
    amount = Math.round(Math.max(0, net) * pct);
    basis = `${site.commissionBps / 100}% of profit (sales − tax − fees − product cost)`;
  } else if (site.commissionType === "flat_monthly") {
    amount = site.flatMonthlyCents * months;
    basis = `Flat ${months} month${months === 1 ? "" : "s"}`;
  }
  return { grossCents: gross, feesCents: fees, taxCents: tax, productCostCents: productCost, netCents: net, amountCents: amount, months, machines: rev.machines, basis };
}

const periodInput = z.object({ siteId: z.uuid(), periodStart: z.iso.date(), periodEnd: z.iso.date() }).refine((v) => v.periodEnd >= v.periodStart, { message: "End is before start", path: ["periodEnd"] });

export async function previewPayout(actor: Actor, raw: z.input<typeof periodInput>) {
  const input = periodInput.parse(raw);
  return query(actor, "vending.payouts", async (tx) => {
    const [site] = await tx.select().from(vendingSites).where(and(eq(vendingSites.id, input.siteId), eq(vendingSites.organizationId, actor.organizationId)));
    if (!site) throw notFound("Location");
    return calcPayout(tx, actor.organizationId, site, input.periodStart, input.periodEnd);
  });
}

export const createPayout = defineCommand({
  name: "vending.createPayout",
  permission: "vending.payouts",
  input: periodInput,
  run: async ({ tx, actor, emit }, input) => {
    const [site] = await tx.select().from(vendingSites).where(and(eq(vendingSites.id, input.siteId), eq(vendingSites.organizationId, actor.organizationId)));
    if (!site) throw notFound("Location");
    if (site.commissionType === "none") throw precondition("This location has no commission set. Set the host's split first.");
    const [overlap] = await tx
      .select({ id: hostPayouts.id })
      .from(hostPayouts)
      .where(and(eq(hostPayouts.siteId, site.id), ne(hostPayouts.status, "void"), lte(hostPayouts.periodStart, input.periodEnd), gte(hostPayouts.periodEnd, input.periodStart)));
    if (overlap) throw precondition("A payout for this location already covers part of that period.");
    const c = await calcPayout(tx, actor.organizationId, site, input.periodStart, input.periodEnd);
    const [p] = await tx
      .insert(hostPayouts)
      .values({ organizationId: actor.organizationId, siteId: site.id, periodStart: input.periodStart, periodEnd: input.periodEnd, grossCents: c.grossCents, feesCents: c.feesCents, taxCents: c.taxCents, productCostCents: c.productCostCents, netCents: c.netCents, commissionType: site.commissionType, commissionBps: site.commissionBps, amountCents: c.amountCents, createdBy: actor.userId })
      .returning({ id: hostPayouts.id });
    await emit({ type: "vending.payout_created", entityType: "host_payout", entityId: p.id, payload: { amountCents: c.amountCents } });
    return { id: p.id, ...c };
  },
});

export const payPayout = defineCommand({
  name: "vending.payPayout",
  permission: "vending.payouts",
  input: z.object({ id: z.uuid(), paidOn: z.iso.date(), method: z.enum(["etransfer", "cheque", "cash", "direct_deposit", "other"]), reference: optText(120) }),
  run: async ({ tx, actor, emit }, input) => {
    const [p] = await tx.select({ p: hostPayouts, site: vendingSites.name }).from(hostPayouts).innerJoin(vendingSites, eq(vendingSites.id, hostPayouts.siteId)).where(and(eq(hostPayouts.id, input.id), eq(hostPayouts.organizationId, actor.organizationId)));
    if (!p) throw notFound("Payout");
    if (p.p.status === "paid") return;
    if (p.p.status === "void") throw precondition("This payout was voided.");
    await tx.update(hostPayouts).set({ status: "paid", paidOn: input.paidOn, method: input.method, reference: input.reference }).where(eq(hostPayouts.id, p.p.id));
    await post(tx, actor.organizationId, {
      date: input.paidOn,
      memo: `Host commission · ${p.site} · ${p.p.periodStart} – ${p.p.periodEnd}`,
      sourceType: "host_payout",
      sourceId: p.p.id,
      sourceEvent: "paid",
      createdBy: actor.userId,
      lines: [
        { account: "host_commissions", debit: p.p.amountCents },
        { account: input.method === "cash" ? "cash" : "bank", credit: p.p.amountCents },
      ],
    });
    await emit({ type: "vending.payout_paid", entityType: "host_payout", entityId: p.p.id, payload: { amountCents: p.p.amountCents } });
  },
});

export const voidPayout = defineCommand({
  name: "vending.voidPayout",
  permission: "vending.payouts",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [p] = await tx.select().from(hostPayouts).where(and(eq(hostPayouts.id, input.id), eq(hostPayouts.organizationId, actor.organizationId)));
    if (!p) throw notFound("Payout");
    if (p.status === "paid") throw precondition("Paid payouts can't be voided.");
    await tx.update(hostPayouts).set({ status: "void" }).where(eq(hostPayouts.id, p.id));
  },
});

export async function listPayouts(actor: Actor, siteId?: string) {
  return query(actor, "vending.payouts", (tx) =>
    tx
      .select({ p: hostPayouts, site: vendingSites.name, hostName: customers.displayName })
      .from(hostPayouts)
      .innerJoin(vendingSites, eq(vendingSites.id, hostPayouts.siteId))
      .leftJoin(customers, eq(customers.id, vendingSites.hostCustomerId))
      .where(and(eq(hostPayouts.organizationId, actor.organizationId), siteId ? eq(hostPayouts.siteId, siteId) : undefined))
      .orderBy(desc(hostPayouts.periodEnd))
      .limit(200),
  );
}

// ---------- Selling machines ----------

/** Sells a machine to a customer: creates the invoice and takes the machine out of your fleet. */
export const sellMachine = defineCommand({
  name: "vending.sellMachine",
  permission: "vending.sell",
  input: z.object({ machineId: z.uuid(), customerId: z.uuid("Choose the buyer"), price: moneyInput, soldOn: z.iso.date(), chargeTax: z.boolean().default(true), note: optText(500) }),
  run: async (ctx, input) => {
    const { tx, actor, emit } = ctx;
    const [m] = await tx.select().from(vendingMachines).where(and(eq(vendingMachines.id, input.machineId), eq(vendingMachines.organizationId, actor.organizationId)));
    if (!m) throw notFound("Machine");
    if (m.status === "sold") throw precondition("This machine was already sold.");
    if (input.price <= 0) throw invalid("Enter the sale price", { price: ["Enter the sale price"] });
    const bps = input.chargeTax ? await vendingTaxBps(tx, actor.organizationId) : 0;
    const desc = [m.make, m.model].filter(Boolean).join(" ");
    const inv = await createInvoice.inTx(ctx, {
      customerId: input.customerId,
      items: [{ serviceId: null, name: `${m.kind === "rental_kiosk" ? "Rental kiosk" : "Vending machine"} ${m.code}${desc ? ` — ${desc}` : ""}`, description: m.serial ? `Serial ${m.serial}${input.note ? `. ${input.note}` : ""}` : input.note, quantity: 1, unitPriceCents: input.price, taxRateBps: bps, optional: false, selected: true }],
      notes: input.note,
    } as never);
    await tx.update(vendingMachines).set({ status: "sold", siteId: null, soldToCustomerId: input.customerId, soldOn: input.soldOn, salePriceCents: input.price, saleInvoiceId: inv.id }).where(eq(vendingMachines.id, m.id));
    await emit({ type: "vending.machine_sold", entityType: "vending_machine", entityId: m.id, payload: { priceCents: input.price, costCents: m.purchaseCostCents } });
    return { invoiceId: inv.id, marginCents: m.purchaseCostCents == null ? null : input.price - m.purchaseCostCents };
  },
});

// ---------- Profit ----------

/**
 * Profit per machine for a period: sales (before HST) − processing fees − product cost − its share of host commissions
 * (each site's payouts split by machine sales). Machines sold in the period show their sale margin separately.
 */
export async function vendingProfit(actor: Actor, start: string, end: string) {
  return query(actor, "vending.view", async (tx) => {
    const bps = await vendingTaxBps(tx, actor.organizationId);
    const rows = await tx.execute<{ id: string; code: string; name: string; kind: string; site: string | null; site_id: string | null; gross: number; fees: number; cogs: number; units: number; rentals: number; lost: number; purchase: number | null }>(sql`
      select m.id, m.code, m.name, m.kind, s.name as site, m.site_id,
        coalesce((select sum(gross_cents) from machine_revenue r where r.machine_id = m.id and r.period_end between ${start} and ${end}),0)::bigint as gross,
        coalesce((select sum(fees_cents) from machine_revenue r where r.machine_id = m.id and r.period_end between ${start} and ${end}),0)::bigint as fees,
        coalesce((select sum(cost_of_sold_cents) from machine_visits v where v.machine_id = m.id and v.visited_at::date between ${start} and ${end}),0)::bigint as cogs,
        coalesce((select sum(units_sold) from machine_visits v where v.machine_id = m.id and v.visited_at::date between ${start} and ${end}),0)::int as units,
        coalesce((select sum(transactions) from machine_revenue r where r.machine_id = m.id and r.channel = 'rental' and r.period_end between ${start} and ${end}),0)::int as rentals,
        coalesce((select sum(units_lost) from machine_revenue r where r.machine_id = m.id and r.period_end between ${start} and ${end}),0)::int as lost,
        m.purchase_cost_cents as purchase
      from vending_machines m left join vending_sites s on s.id = m.site_id
      where m.organization_id = ${actor.organizationId} and m.status <> 'sold'
      order by m.code`);
    const payouts = await tx.execute<{ site_id: string; amount: number }>(sql`
      select site_id, sum(amount_cents)::bigint as amount from host_payouts
      where organization_id = ${actor.organizationId} and status <> 'void' and period_end between ${start} and ${end} group by site_id`);
    const siteGross = new Map<string, number>();
    for (const r of rows) if (r.site_id) siteGross.set(r.site_id, (siteGross.get(r.site_id) ?? 0) + Number(r.gross));
    const machines = rows.map((r) => {
      const gross = Number(r.gross);
      const tax = includedTax(gross, bps);
      const sitePayout = Number(payouts.find((p) => p.site_id === r.site_id)?.amount ?? 0);
      const share = r.site_id && siteGross.get(r.site_id) ? Math.round((sitePayout * gross) / siteGross.get(r.site_id)!) : 0;
      const profit = gross - tax - Number(r.fees) - Number(r.cogs) - share;
      return { id: r.id, code: r.code, name: r.name, kind: r.kind, site: r.site, salesCents: gross - tax, taxCents: tax, feesCents: Number(r.fees), productCostCents: Number(r.cogs), hostCents: share, profitCents: profit, unitsSold: r.units, rentals: r.rentals, unitsLost: r.lost, purchaseCostCents: r.purchase == null ? null : Number(r.purchase), marginPct: gross - tax > 0 ? Math.round((profit / (gross - tax)) * 1000) / 10 : null };
    });
    const sold = await tx.select({ m: vendingMachines, buyer: customers.displayName }).from(vendingMachines).leftJoin(customers, eq(customers.id, vendingMachines.soldToCustomerId)).where(and(eq(vendingMachines.organizationId, actor.organizationId), eq(vendingMachines.status, "sold"), gte(vendingMachines.soldOn, start), lte(vendingMachines.soldOn, end)));
    const sales = sold.map(({ m, buyer }) => ({ id: m.id, code: m.code, name: m.name, buyer, soldOn: m.soldOn, priceCents: m.salePriceCents ?? 0, costCents: m.purchaseCostCents, marginCents: m.purchaseCostCents == null ? null : (m.salePriceCents ?? 0) - m.purchaseCostCents }));
    const sum = (k: keyof (typeof machines)[number]) => machines.reduce((a, x) => a + (Number(x[k]) || 0), 0);
    return {
      machines,
      sales,
      totals: { salesCents: sum("salesCents"), feesCents: sum("feesCents"), productCostCents: sum("productCostCents"), hostCents: sum("hostCents"), profitCents: sum("profitCents"), machineSalesCents: sales.reduce((a, s) => a + s.priceCents, 0), machineMarginCents: sales.reduce((a, s) => a + (s.marginCents ?? 0), 0) },
    };
  });
}
