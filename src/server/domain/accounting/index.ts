import "server-only";
import { sql } from "drizzle-orm";
import { query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { ensureLedger } from "../ledger";

/**
 * Financial reports, all computed from the double-entry ledger (the books are the single source of truth).
 * Dates are local business dates (YYYY-MM-DD); ranges are [from, to).
 * Formulas are documented in docs/PRODUCT_SPEC.md §7 and docs/ACCOUNTING.md.
 */

type AccountRow = { id: string; code: string; name: string; type: string; system_key: string | null; is_contra: boolean; debit: number; credit: number };

async function balances(actor: Actor, from: string | null, to: string) {
  return query(actor, "accounting.view", async (tx) => {
    await ensureLedger(tx, actor.organizationId);
    const rows = await tx.execute<AccountRow>(sql`
      select a.id, a.code, a.name, a.type, a.system_key, a.is_contra,
             coalesce(sum(l.debit_cents), 0)::bigint as debit, coalesce(sum(l.credit_cents), 0)::bigint as credit
      from ledger_accounts a
      left join journal_lines l on l.account_id = a.id
      left join journal_entries e on e.id = l.entry_id
      where a.organization_id = ${actor.organizationId}
        and (e.id is null or (e.entry_date < ${to} ${from ? sql`and e.entry_date >= ${from}` : sql``}))
      group by a.id order by a.code`);
    return rows.map((r) => ({ ...r, debit: Number(r.debit), credit: Number(r.credit) }));
  });
}

/** Natural balance: assets & expenses are debit-normal; liabilities, equity & income are credit-normal (contra flips). */
function natural(r: AccountRow) {
  const debitNormal = r.type === "asset" || r.type === "expense";
  const v = debitNormal ? r.debit - r.credit : r.credit - r.debit;
  return v;
}

export async function profitAndLoss(actor: Actor, from: string, to: string) {
  const rows = await balances(actor, from, to);
  const income = rows.filter((r) => r.type === "income");
  const expense = rows.filter((r) => r.type === "expense");
  const revenue = income.filter((r) => !r.is_contra).reduce((s, r) => s + natural(r), 0);
  const refunds = income.filter((r) => r.is_contra).reduce((s, r) => s + (r.debit - r.credit), 0);
  const netRevenue = revenue - refunds;
  const wages = expense.filter((r) => r.system_key === "wages" || r.system_key === "payroll_employer").reduce((s, r) => s + natural(r), 0);
  const operating = expense.filter((r) => r.system_key !== "wages" && r.system_key !== "payroll_employer").reduce((s, r) => s + natural(r), 0);
  return {
    from,
    to,
    revenueCents: revenue,
    refundsCents: refunds,
    netRevenueCents: netRevenue,
    crewCompensationCents: wages,
    operatingExpensesCents: operating,
    netProfitCents: netRevenue - wages - operating,
    incomeLines: income.filter((r) => r.debit || r.credit).map((r) => ({ code: r.code, name: r.name, amountCents: r.is_contra ? -(r.debit - r.credit) : natural(r) })),
    expenseLines: expense.filter((r) => r.debit || r.credit).map((r) => ({ code: r.code, name: r.name, amountCents: natural(r) })),
  };
}

/** GST/HST return figures for a period: tax collected (line 105) less input tax credits (line 108). */
export async function hstReport(actor: Actor, from: string, to: string) {
  const rows = await balances(actor, from, to);
  const collected = rows.find((r) => r.system_key === "hst_payable");
  const itc = rows.find((r) => r.system_key === "hst_itc");
  const revenue = rows.filter((r) => r.type === "income").reduce((s, r) => s + (r.credit - r.debit), 0);
  const taxCollected = collected ? collected.credit - collected.debit : 0;
  const inputTaxCredits = itc ? itc.debit - itc.credit : 0;
  return { from, to, salesCents: revenue, taxCollectedCents: taxCollected, inputTaxCreditsCents: inputTaxCredits, netTaxCents: taxCollected - inputTaxCredits };
}

export async function balanceSheet(actor: Actor, asOf: string) {
  const rows = await balances(actor, null, asOf);
  const assets = rows.filter((r) => r.type === "asset").map((r) => ({ code: r.code, name: r.name, amountCents: natural(r) }));
  const liabilities = rows.filter((r) => r.type === "liability").map((r) => ({ code: r.code, name: r.name, amountCents: natural(r) }));
  const equity = rows.filter((r) => r.type === "equity").map((r) => ({ code: r.code, name: r.name, amountCents: natural(r) }));
  const earnings = rows.filter((r) => r.type === "income").reduce((s, r) => s + (r.credit - r.debit), 0) - rows.filter((r) => r.type === "expense").reduce((s, r) => s + (r.debit - r.credit), 0);
  const sum = (a: { amountCents: number }[]) => a.reduce((s, x) => s + x.amountCents, 0);
  return {
    asOf,
    assets: assets.filter((a) => a.amountCents !== 0),
    liabilities: liabilities.filter((a) => a.amountCents !== 0),
    equity: [...equity.filter((a) => a.amountCents !== 0), { code: "—", name: "Earnings to date", amountCents: earnings }],
    totalAssetsCents: sum(assets),
    totalLiabilitiesCents: sum(liabilities),
    totalEquityCents: sum(equity) + earnings,
  };
}

/** Net cash flow: change in bank, cash and Stripe balances over the period, split into money in and money out. */
export async function cashFlow(actor: Actor, from: string, to: string) {
  return query(actor, "accounting.view", async (tx) => {
    const rows = await tx.execute<{ source_type: string; inflow: number; outflow: number }>(sql`
      select e.source_type, coalesce(sum(l.debit_cents),0)::bigint as inflow, coalesce(sum(l.credit_cents),0)::bigint as outflow
      from journal_lines l join journal_entries e on e.id = l.entry_id join ledger_accounts a on a.id = l.account_id
      where l.organization_id = ${actor.organizationId} and a.system_key in ('bank','cash','stripe')
        and e.entry_date >= ${from} and e.entry_date < ${to}
      group by e.source_type`);
    const by = rows.map((r) => ({ source: r.source_type, inflowCents: Number(r.inflow), outflowCents: Number(r.outflow) }));
    const inflow = by.reduce((s, r) => s + r.inflowCents, 0);
    const outflow = by.reduce((s, r) => s + r.outflowCents, 0);
    return { from, to, inflowCents: inflow, outflowCents: outflow, netCents: inflow - outflow, bySource: by };
  });
}

/** Receivables aging by days past due, as of today. */
export async function receivablesAging(actor: Actor, today: string) {
  return query(actor, "accounting.view", async (tx) => {
    const rows = await tx.execute<{ bucket: string; n: number; amount: number }>(sql`
      select case
          when due_date is null or due_date >= ${today} then 'current'
          when ${today}::date - due_date <= 30 then '1-30'
          when ${today}::date - due_date <= 60 then '31-60'
          when ${today}::date - due_date <= 90 then '61-90'
          else '90+' end as bucket,
        count(*)::int as n, coalesce(sum(total_cents - amount_paid_cents),0)::bigint as amount
      from invoices where organization_id = ${actor.organizationId} and status in ('open','partially_paid')
      group by 1`);
    const order = ["current", "1-30", "31-60", "61-90", "90+"];
    return order.map((b) => {
      const r = rows.find((x) => x.bucket === b);
      return { bucket: b, count: r ? Number(r.n) : 0, amountCents: r ? Number(r.amount) : 0 };
    });
  });
}

export async function journal(actor: Actor, from: string, to: string, limit = 300) {
  return query(actor, "accounting.view", async (tx) => {
    const rows = await tx.execute<{ id: string; entry_date: string; memo: string; source_type: string; source_id: string | null; source_event: string; lines: { code: string; name: string; debit: number; credit: number }[] }>(sql`
      select e.id, e.entry_date::text, e.memo, e.source_type, e.source_id, e.source_event,
        json_agg(json_build_object('code', a.code, 'name', a.name, 'debit', l.debit_cents, 'credit', l.credit_cents) order by l.debit_cents desc) as lines
      from journal_entries e join journal_lines l on l.entry_id = e.id join ledger_accounts a on a.id = l.account_id
      where e.organization_id = ${actor.organizationId} and e.entry_date >= ${from} and e.entry_date < ${to}
      group by e.id order by e.entry_date desc, e.created_at desc limit ${limit}`);
    return rows;
  });
}

/** Trial balance must always net to zero; exposed for the books health check. */
export async function trialBalance(actor: Actor) {
  const rows = await balances(actor, null, "9999-12-31");
  const dr = rows.reduce((s, r) => s + r.debit, 0);
  const cr = rows.reduce((s, r) => s + r.credit, 0);
  return { debitCents: dr, creditCents: cr, balanced: dr === cr };
}

/**
 * Completed vs collected (docs/PRODUCT_SPEC.md §7):
 * - completed: pre-tax value of jobs completed in the range
 * - collected: pre-tax portion of payments received in the range, less refunds issued in the range
 */
export async function completedVsCollected(actor: Actor, fromIso: string, toIso: string) {
  return query(actor, "accounting.view", async (tx) => {
    const [r] = await tx.execute<{ completed: number; collected: number; refunded: number }>(sql`
      select
        (select coalesce(sum(subtotal_cents - discount_cents),0) from jobs where organization_id = ${actor.organizationId} and deleted_at is null and status = 'completed' and completed_at >= ${fromIso} and completed_at < ${toIso})::bigint as completed,
        (select coalesce(sum(round(p.amount_cents::numeric * (i.subtotal_cents - i.discount_cents) / nullif(i.total_cents,0))),0) from payments p join invoices i on i.id = p.invoice_id
           where p.organization_id = ${actor.organizationId} and p.status = 'succeeded' and p.received_at >= ${fromIso} and p.received_at < ${toIso})::bigint as collected,
        (select coalesce(sum(round(r.amount_cents::numeric * (i.subtotal_cents - i.discount_cents) / nullif(i.total_cents,0))),0) from refunds r join payments p on p.id = r.payment_id join invoices i on i.id = p.invoice_id
           where r.organization_id = ${actor.organizationId} and r.status = 'succeeded' and r.refunded_at >= ${fromIso} and r.refunded_at < ${toIso})::bigint as refunded`);
    return { completedCents: Number(r.completed), collectedCents: Number(r.collected) - Number(r.refunded), refundedCents: Number(r.refunded) };
  });
}
