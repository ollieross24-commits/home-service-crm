import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { expenseCategories, journalEntries, journalLines, ledgerAccounts } from "@/server/db/schema";

/**
 * Chart of accounts for a small Canadian service business.
 * `key` accounts are posted to automatically; codes follow a common small-business layout.
 */
export const DEFAULT_ACCOUNTS: { code: string; name: string; type: "asset" | "liability" | "equity" | "income" | "expense"; key?: string; contra?: boolean }[] = [
  { code: "1000", name: "Bank — chequing", type: "asset", key: "bank" },
  { code: "1010", name: "Cash on hand", type: "asset", key: "cash" },
  { code: "1020", name: "Stripe balance", type: "asset", key: "stripe" },
  { code: "1100", name: "Accounts receivable", type: "asset", key: "ar" },
  { code: "1200", name: "GST/HST paid (input tax credits)", type: "asset", key: "hst_itc" },
  { code: "1500", name: "Equipment & vehicles", type: "asset" },
  { code: "2000", name: "Accounts payable", type: "liability", key: "ap" },
  { code: "2100", name: "GST/HST collected", type: "liability", key: "hst_payable" },
  { code: "2200", name: "Tips owed to crew", type: "liability", key: "tips_payable" },
  { code: "2300", name: "Payroll liabilities", type: "liability", key: "payroll_liabilities" },
  { code: "2400", name: "Gift certificates owed", type: "liability", key: "gift_certificates" },
  { code: "3000", name: "Owner's equity", type: "equity", key: "equity" },
  { code: "3100", name: "Owner's draws", type: "equity", key: "draws" },
  { code: "4000", name: "Service revenue", type: "income", key: "revenue" },
  { code: "4900", name: "Refunds & returns", type: "income", key: "refunds", contra: true },
  { code: "5000", name: "Chemicals & cleaning supplies", type: "expense", key: "exp_supplies" },
  { code: "5100", name: "Fuel & vehicle", type: "expense", key: "exp_vehicle" },
  { code: "5200", name: "Equipment & tools", type: "expense", key: "exp_equipment" },
  { code: "5300", name: "Advertising & marketing", type: "expense", key: "exp_marketing" },
  { code: "5400", name: "Insurance", type: "expense", key: "exp_insurance" },
  { code: "5500", name: "Software & subscriptions", type: "expense", key: "exp_software" },
  { code: "5600", name: "Bank & payment processing fees", type: "expense", key: "fees" },
  { code: "5700", name: "Subcontractors", type: "expense", key: "exp_subcontract" },
  { code: "5800", name: "Office & phone", type: "expense", key: "exp_office" },
  { code: "5850", name: "Meals & entertainment", type: "expense", key: "exp_meals" },
  { code: "5900", name: "Other expenses", type: "expense", key: "exp_other" },
  { code: "6000", name: "Wages", type: "expense", key: "wages" },
  { code: "6100", name: "Employer payroll contributions (CPP/EI)", type: "expense", key: "payroll_employer" },
  { code: "4100", name: "Vending & kiosk sales", type: "income", key: "vending_sales" },
  { code: "4200", name: "Equipment sales (machines sold)", type: "income", key: "equipment_sales" },
  { code: "5060", name: "Vending products (cost of goods)", type: "expense", key: "vending_cogs" },
  { code: "6200", name: "Host commissions", type: "expense", key: "host_commissions" },
];

const DEFAULT_EXPENSE_CATEGORIES: [string, string][] = [
  ["Chemicals & supplies", "exp_supplies"],
  ["Fuel & vehicle", "exp_vehicle"],
  ["Equipment & tools", "exp_equipment"],
  ["Advertising & marketing", "exp_marketing"],
  ["Insurance", "exp_insurance"],
  ["Software & subscriptions", "exp_software"],
  ["Subcontractors", "exp_subcontract"],
  ["Office & phone", "exp_office"],
  ["Meals & entertainment", "exp_meals"],
  ["Bank & payment fees", "fees"],
  ["Other", "exp_other"],
  ["Vending products", "vending_cogs"],
];

/** Idempotently creates the chart of accounts and expense categories for an organization. */
export async function ensureLedger(tx: Tx, organizationId: string) {
  const existing = await tx.select({ key: ledgerAccounts.systemKey, code: ledgerAccounts.code }).from(ledgerAccounts).where(eq(ledgerAccounts.organizationId, organizationId));
  if (existing.length > 0) {
    // Accounts added in later versions are created for existing businesses too.
    const missing = DEFAULT_ACCOUNTS.filter((a) => a.key && !existing.some((e) => e.key === a.key) && !existing.some((e) => e.code === a.code));
    if (missing.length) {
      const rows = await tx.insert(ledgerAccounts).values(missing.map((a) => ({ organizationId, code: a.code, name: a.name, type: a.type, systemKey: a.key ?? null, isContra: !!a.contra }))).onConflictDoNothing().returning({ id: ledgerAccounts.id, key: ledgerAccounts.systemKey });
      const vc = rows.find((r) => r.key === "vending_cogs");
      if (vc) await tx.insert(expenseCategories).values({ organizationId, name: "Vending products", accountId: vc.id }).onConflictDoNothing();
    }
    return;
  }
  const rows = await tx
    .insert(ledgerAccounts)
    .values(DEFAULT_ACCOUNTS.map((a) => ({ organizationId, code: a.code, name: a.name, type: a.type, systemKey: a.key ?? null, isContra: !!a.contra })))
    .onConflictDoNothing()
    .returning({ id: ledgerAccounts.id, key: ledgerAccounts.systemKey });
  const byKey = new Map(rows.map((r) => [r.key, r.id]));
  await tx
    .insert(expenseCategories)
    .values(DEFAULT_EXPENSE_CATEGORIES.filter(([, k]) => byKey.get(k)).map(([name, k]) => ({ organizationId, name, accountId: byKey.get(k)! })))
    .onConflictDoNothing();
}

export async function accountIds(tx: Tx, organizationId: string) {
  await ensureLedger(tx, organizationId);
  const rows = await tx.select({ id: ledgerAccounts.id, key: ledgerAccounts.systemKey }).from(ledgerAccounts).where(eq(ledgerAccounts.organizationId, organizationId));
  const map = new Map(rows.filter((r) => r.key).map((r) => [r.key!, r.id]));
  return (key: string) => {
    const id = map.get(key);
    if (!id) throw new Error(`Ledger account "${key}" is missing`);
    return id;
  };
}

export type PostingLine = { account: string; debit?: number; credit?: number; memo?: string };

/**
 * Posts a balanced journal entry exactly once per (source, event). Returns false if it was already posted.
 * Accounts are given by system key ("ar", "revenue") or by account id ("id:<uuid>").
 */
export async function post(
  tx: Tx,
  organizationId: string,
  e: { date: string; memo: string; sourceType: string; sourceId: string | null; sourceEvent: string; lines: PostingLine[]; createdBy?: string | null; reversalOf?: string | null },
): Promise<boolean> {
  const lines = e.lines.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
  if (!lines.length) return false;
  const dr = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const cr = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (dr !== cr) throw new Error(`Unbalanced posting for ${e.sourceType}/${e.sourceEvent}: ${dr} vs ${cr}`);
  const acct = await accountIds(tx, organizationId);
  const [entry] = await tx
    .insert(journalEntries)
    .values({ organizationId, entryDate: e.date, memo: e.memo, sourceType: e.sourceType, sourceId: e.sourceId, sourceEvent: e.sourceEvent, createdBy: e.createdBy ?? null, reversalOf: e.reversalOf ?? null })
    .onConflictDoNothing()
    .returning({ id: journalEntries.id });
  if (!entry) return false;
  await tx.insert(journalLines).values(
    lines.map((l) => ({
      organizationId,
      entryId: entry.id,
      accountId: l.account.startsWith("id:") ? l.account.slice(3) : acct(l.account),
      debitCents: l.debit ?? 0,
      creditCents: l.credit ?? 0,
      memo: l.memo ?? null,
    })),
  );
  return true;
}

/** Posts the mirror image of an existing entry (for voids/corrections). Entries are never edited. */
export async function reverse(tx: Tx, organizationId: string, original: { sourceType: string; sourceId: string; sourceEvent: string }, e: { date: string; memo: string; sourceEvent: string; createdBy?: string | null }) {
  const [orig] = await tx
    .select()
    .from(journalEntries)
    .where(and(eq(journalEntries.organizationId, organizationId), eq(journalEntries.sourceType, original.sourceType), eq(journalEntries.sourceId, original.sourceId), eq(journalEntries.sourceEvent, original.sourceEvent)));
  if (!orig) return false;
  const lines = await tx.select().from(journalLines).where(eq(journalLines.entryId, orig.id)).orderBy(asc(journalLines.id));
  return post(tx, organizationId, {
    date: e.date,
    memo: e.memo,
    sourceType: original.sourceType,
    sourceId: original.sourceId,
    sourceEvent: e.sourceEvent,
    createdBy: e.createdBy,
    reversalOf: orig.id,
    lines: lines.map((l) => ({ account: `id:${l.accountId}`, debit: l.creditCents, credit: l.debitCents, memo: l.memo ?? undefined })),
  });
}

/** Cash/bank account a payment method lands in. */
export function depositAccountFor(provider: "manual" | "stripe", method: string) {
  if (provider === "stripe") return "stripe";
  if (method === "cash") return "cash";
  return "bank";
}
