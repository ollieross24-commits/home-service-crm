import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gte, ilike, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { expenseCategories, expenses, files, jobs, ledgerAccounts, organizations, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound } from "../_core/errors";
import { moneyInput, optText, uuidOrNull } from "../_core/schemas";
import { ensureLedger, post, reverse } from "../ledger";

export async function listExpenseCategories(actor: Actor) {
  return query(actor, null, async (tx) => {
    await ensureLedger(tx, actor.organizationId);
    return tx
      .select({ id: expenseCategories.id, name: expenseCategories.name, active: expenseCategories.active, accountCode: ledgerAccounts.code, accountName: ledgerAccounts.name })
      .from(expenseCategories)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, expenseCategories.accountId))
      .where(eq(expenseCategories.organizationId, actor.organizationId))
      .orderBy(asc(expenseCategories.name));
  });
}

export const createExpenseCategory = defineCommand({
  name: "expenses.createCategory",
  permission: "accounting.manage",
  input: z.object({ name: z.string().trim().min(1).max(60) }),
  run: async ({ tx, actor }, input) => {
    await ensureLedger(tx, actor.organizationId);
    // each custom category gets its own expense account in the 59xx range
    const [{ max }] = await tx
      .select({ max: sql<number>`coalesce(max(code::int), 5900)::int` })
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.organizationId, actor.organizationId), sql`${ledgerAccounts.code} ~ '^59[0-9]{2}$'`));
    const [acct] = await tx
      .insert(ledgerAccounts)
      .values({ organizationId: actor.organizationId, code: String(Math.min(max + 10, 5999)), name: input.name, type: "expense" })
      .returning({ id: ledgerAccounts.id });
    const [cat] = await tx.insert(expenseCategories).values({ organizationId: actor.organizationId, name: input.name, accountId: acct.id }).returning({ id: expenseCategories.id });
    return cat;
  },
});

const expenseInput = z.object({
  vendor: z.string().trim().min(1, "Who was it paid to?").max(120),
  description: optText(1000),
  categoryId: z.uuid("Choose a category"),
  amount: moneyInput,
  tax: moneyInput.optional().default(0),
  incurredOn: z.iso.date("Enter the date"),
  paymentMethod: z.enum(["card", "cash", "etransfer", "cheque", "debit", "other"]).default("card"),
  paidFrom: z.enum(["bank", "cash", "owner"]).default("bank"),
  receiptFileId: uuidOrNull,
  jobId: uuidOrNull,
});

async function postExpense(tx: Tx, orgId: string, e: typeof expenses.$inferSelect, event = "recorded") {
  const [cat] = await tx.select({ accountId: expenseCategories.accountId }).from(expenseCategories).where(eq(expenseCategories.id, e.categoryId));
  await post(tx, orgId, {
    date: e.incurredOn,
    memo: `Expense: ${e.vendor}`,
    sourceType: "expense",
    sourceId: e.id,
    sourceEvent: event,
    createdBy: e.createdBy,
    lines: [
      { account: `id:${cat.accountId}`, debit: e.amountCents },
      { account: "hst_itc", debit: e.taxCents },
      // paid by the owner personally = owner contributed money to the business
      { account: e.paidFrom === "cash" ? "cash" : e.paidFrom === "owner" ? "equity" : "bank", credit: e.totalCents },
    ],
  });
}


/** The expense's current posting (latest non-reversal entry) and the next revision number. */
async function currentPosting(tx: Tx, orgId: string, expenseId: string) {
  const rows = await tx.execute<{ source_event: string; is_reversal: boolean }>(
    sql`select source_event, reversal_of is not null as is_reversal from journal_entries where organization_id = ${orgId} and source_type = 'expense' and source_id = ${expenseId} order by created_at desc, id desc`,
  );
  const latest = rows.find((r) => !r.is_reversal);
  const revision = rows.filter((r) => r.is_reversal).length + 1;
  return { latestEvent: latest?.source_event ?? null, revision };
}

export const createExpense = defineCommand({
  name: "expenses.create",
  permission: "expenses.create",
  input: expenseInput,
  run: async ({ tx, actor, emit }, input) => {
    await ensureLedger(tx, actor.organizationId);
    const [cat] = await tx.select().from(expenseCategories).where(and(eq(expenseCategories.id, input.categoryId), eq(expenseCategories.organizationId, actor.organizationId)));
    if (!cat) throw invalid("Choose a category", { categoryId: ["Unknown category"] });
    if (input.amount <= 0) throw invalid("Enter the amount", { amount: ["Enter the amount"] });
    if (input.tax > input.amount) throw invalid("Tax can't be more than the amount", { tax: ["Too high"] });
    if (input.jobId) {
      const [j] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.organizationId, actor.organizationId)));
      if (!j) throw invalid("Unknown job");
    }
    const [e] = await tx
      .insert(expenses)
      .values({
        organizationId: actor.organizationId,
        vendor: input.vendor,
        description: input.description,
        categoryId: cat.id,
        amountCents: input.amount,
        taxCents: input.tax,
        totalCents: input.amount + input.tax,
        incurredOn: input.incurredOn,
        paymentMethod: input.paymentMethod,
        paidFrom: input.paidFrom,
        receiptFileId: input.receiptFileId,
        jobId: input.jobId,
        createdBy: actor.userId,
      })
      .returning();
    if (input.receiptFileId) await tx.update(files).set({ entityType: "expense", entityId: e.id }).where(and(eq(files.id, input.receiptFileId), eq(files.organizationId, actor.organizationId)));
    await postExpense(tx, actor.organizationId, e);
    await emit({ type: "expense.created", entityType: "expense", entityId: e.id, payload: { totalCents: e.totalCents, categoryId: cat.id } });
    return { id: e.id };
  },
});

/** Expenses are corrected by reversing the original posting and posting the new amounts. */
export const updateExpense = defineCommand({
  name: "expenses.update",
  permission: "expenses.edit",
  input: expenseInput.extend({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select().from(expenses).where(and(eq(expenses.id, input.id), eq(expenses.organizationId, actor.organizationId), isNull(expenses.deletedAt)));
    if (!cur) throw notFound("Expense");
    if (input.tax > input.amount) throw invalid("Tax can't be more than the amount", { tax: ["Too high"] });
    const { latestEvent, revision } = await currentPosting(tx, actor.organizationId, cur.id);
    if (latestEvent) await reverse(tx, actor.organizationId, { sourceType: "expense", sourceId: cur.id, sourceEvent: latestEvent }, { date: input.incurredOn, memo: `Correction: ${cur.vendor}`, sourceEvent: `reversed-${revision}`, createdBy: actor.userId });
    const [e] = await tx
      .update(expenses)
      .set({
        vendor: input.vendor,
        description: input.description,
        categoryId: input.categoryId,
        amountCents: input.amount,
        taxCents: input.tax,
        totalCents: input.amount + input.tax,
        incurredOn: input.incurredOn,
        paymentMethod: input.paymentMethod,
        paidFrom: input.paidFrom,
        receiptFileId: input.receiptFileId ?? cur.receiptFileId,
        jobId: input.jobId,
      })
      .where(eq(expenses.id, cur.id))
      .returning();
    await postExpense(tx, actor.organizationId, e, `revised-${revision}`);
  },
});

export const deleteExpense = defineCommand({
  name: "expenses.delete",
  permission: "expenses.delete",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select().from(expenses).where(and(eq(expenses.id, input.id), eq(expenses.organizationId, actor.organizationId), isNull(expenses.deletedAt)));
    if (!cur) throw notFound("Expense");
    const { latestEvent } = await currentPosting(tx, actor.organizationId, cur.id);
    if (latestEvent) await reverse(tx, actor.organizationId, { sourceType: "expense", sourceId: cur.id, sourceEvent: latestEvent }, { date: cur.incurredOn, memo: `Deleted expense: ${cur.vendor}`, sourceEvent: "deleted", createdBy: actor.userId });
    await tx.update(expenses).set({ deletedAt: new Date() }).where(eq(expenses.id, cur.id));
  },
});

export async function listExpenses(actor: Actor, f: { q?: string; categoryId?: string; from?: string; to?: string; page?: number } = {}) {
  const pageSize = 50;
  const page = Math.max(1, f.page ?? 1);
  return query(actor, "expenses.view", async (tx) => {
    const conds: (SQL | undefined)[] = [eq(expenses.organizationId, actor.organizationId), isNull(expenses.deletedAt)];
    if (f.categoryId) conds.push(eq(expenses.categoryId, f.categoryId));
    if (f.from) conds.push(gte(expenses.incurredOn, f.from));
    if (f.to) conds.push(lt(expenses.incurredOn, f.to));
    if (f.q?.trim()) conds.push(or(ilike(expenses.vendor, `%${f.q.trim()}%`), ilike(expenses.description, `%${f.q.trim()}%`)));
    const where = and(...conds);
    const rows = await tx
      .select({ expense: expenses, categoryName: expenseCategories.name, createdByName: user.name, receiptName: files.filename })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
      .leftJoin(user, eq(user.id, expenses.createdBy))
      .leftJoin(files, eq(files.id, expenses.receiptFileId))
      .where(where)
      .orderBy(desc(expenses.incurredOn), desc(expenses.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [tot] = await tx.select({ n: sql<number>`count(*)::int`, amount: sql<number>`coalesce(sum(amount_cents),0)::bigint`, tax: sql<number>`coalesce(sum(tax_cents),0)::bigint` }).from(expenses).where(where);
    const byCategory = await tx
      .select({ name: expenseCategories.name, amount: sql<number>`coalesce(sum(${expenses.amountCents}),0)::bigint` })
      .from(expenses)
      .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
      .where(where)
      .groupBy(expenseCategories.name)
      .orderBy(desc(sql`sum(${expenses.amountCents})`));
    return { rows, total: tot.n, page, pageSize, amountCents: Number(tot.amount), taxCents: Number(tot.tax), byCategory: byCategory.map((b) => ({ name: b.name, amountCents: Number(b.amount) })) };
  });
}

export async function orgTimezone(actor: Actor) {
  return query(actor, null, async (tx) => (await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId)))[0].tz);
}
