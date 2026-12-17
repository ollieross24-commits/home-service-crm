import "server-only";
import { BA_KEYS } from "@/lib/before-after";
import { z } from "zod";
import { q } from "@/server/db/qualified";
import { addDays, format } from "date-fns";
import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { addresses, customers, invoiceItems, invoices, jobItems, jobs, organizations, payments, referralCards, refunds, user } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { localParts } from "../scheduling";
import { defineCommand, query, type CommandContext } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { optText } from "../_core/schemas";
import { discountInput, lineItemInput, normalizeDiscount, totalsFor } from "../jobs";
import { post, reverse } from "../ledger";
import { appUrl } from "@/lib/app-url";

export function invoicePublicUrl(token: string) {
  return `${appUrl()}/p/invoice/${token}`;
}

async function orgInfo(tx: Tx, orgId: string) {
  const [o] = await tx.select({ settings: organizations.settings, timezone: organizations.timezone, name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));
  return o;
}

const localDate = (d: Date, tz: string) => localParts(d, tz).date;

// ---------- Create ----------

export const createInvoiceFromJob = defineCommand({
  name: "invoices.fromJob",
  permission: "invoices.create",
  input: z.object({ jobId: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (job.status === "cancelled") throw precondition("Cancelled jobs can't be invoiced.");
    const [existing] = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.jobId, job.id), ne(invoices.status, "void")));
    if (existing) throw conflict("This job already has an invoice.");
    const items = await tx.select().from(jobItems).where(eq(jobItems.jobId, job.id)).orderBy(asc(jobItems.sortOrder));
    const o = await orgInfo(tx, actor.organizationId);
    const number = await nextNumber(tx, actor.organizationId, "invoice");
    const [inv] = await tx
      .insert(invoices)
      .values({
        organizationId: actor.organizationId,
        number,
        customerId: job.customerId,
        jobId: job.id,
        addressId: job.addressId,
        status: "draft",
        dueDate: format(addDays(new Date(), o.settings.invoiceDueDays ?? 14), "yyyy-MM-dd"),
        discountType: job.discountType,
        discountValue: job.discountValue,
        subtotalCents: job.subtotalCents,
        discountCents: job.discountCents,
        taxCents: job.taxCents,
        totalCents: job.totalCents,
        terms: o.settings.documents?.invoiceTerms || o.settings.confirmationTerms || null,
        publicToken: generateToken(24),
        createdBy: actor.userId,
      })
      .returning({ id: invoices.id, number: invoices.number });
    if (items.length) {
      await tx.insert(invoiceItems).values(
        items.map((i) => ({
          organizationId: actor.organizationId,
          invoiceId: inv.id,
          name: i.name,
          description: i.description,
          quantity: i.quantity,
          unitPriceCents: i.unitPriceCents,
          taxRateBps: i.taxRateBps,
          lineTotalCents: i.lineTotalCents,
          sortOrder: i.sortOrder,
        })),
      );
    }
    await emit({ type: "invoice.created", entityType: "invoice", entityId: inv.id, payload: { number, jobId: job.id, customerId: job.customerId, totalCents: job.totalCents } });
    return inv;
  },
});

export const createInvoice = defineCommand({
  name: "invoices.create",
  permission: "invoices.create",
  input: z.object({
    customerId: z.uuid("Choose a customer"),
    items: z.array(lineItemInput).min(1, "Add at least one item").max(100),
    discount: discountInput,
    notes: optText(5000),
    dueDate: z.union([z.iso.date(), z.literal(""), z.null()]).optional().transform((v) => v || null),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)));
    if (!c) throw notFound("Customer");
    const [addr] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.customerId, c.id), isNull(addresses.deletedAt))).orderBy(desc(addresses.isPrimary)).limit(1);
    const o = await orgInfo(tx, actor.organizationId);
    const disc = normalizeDiscount(input.discount);
    const totals = totalsFor(input.items, disc.calc);
    const number = await nextNumber(tx, actor.organizationId, "invoice");
    const [inv] = await tx
      .insert(invoices)
      .values({
        organizationId: actor.organizationId,
        number,
        customerId: c.id,
        addressId: addr?.id ?? null,
        status: "draft",
        dueDate: input.dueDate ?? format(addDays(new Date(), o.settings.invoiceDueDays ?? 14), "yyyy-MM-dd"),
        discountType: disc.type,
        discountValue: disc.stored,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        notes: input.notes,
        terms: o.settings.documents?.invoiceTerms || o.settings.confirmationTerms || null,
        publicToken: generateToken(24),
        createdBy: actor.userId,
      })
      .returning({ id: invoices.id, number: invoices.number });
    await tx.insert(invoiceItems).values(
      input.items.map((i, idx) => ({
        organizationId: actor.organizationId,
        invoiceId: inv.id,
        name: i.name,
        description: i.description,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        taxRateBps: i.taxRateBps,
        lineTotalCents: totals.lineTotals[idx],
        sortOrder: idx,
      })),
    );
    await emit({ type: "invoice.created", entityType: "invoice", entityId: inv.id, payload: { number, customerId: c.id, totalCents: totals.totalCents } });
    return inv;
  },
});

export const updateDraftInvoice = defineCommand({
  name: "invoices.updateDraft",
  permission: "invoices.edit",
  input: z.object({ id: z.uuid(), items: z.array(lineItemInput).min(1).max(100), discount: discountInput, notes: optText(5000), dueDate: z.iso.date() }),
  run: async ({ tx, actor }, input) => {
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, input.id), eq(invoices.organizationId, actor.organizationId)));
    if (!inv) throw notFound("Invoice");
    if (inv.status !== "draft") throw precondition("Issued invoices can't be edited. Void it and create a new one.");
    const disc = normalizeDiscount(input.discount);
    const totals = totalsFor(input.items, disc.calc);
    await tx
      .update(invoices)
      .set({ discountType: disc.type, discountValue: disc.stored, subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, taxCents: totals.taxCents, totalCents: totals.totalCents, notes: input.notes, dueDate: input.dueDate })
      .where(eq(invoices.id, inv.id));
    await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    await tx.insert(invoiceItems).values(
      input.items.map((i, idx) => ({ organizationId: actor.organizationId, invoiceId: inv.id, name: i.name, description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, taxRateBps: i.taxRateBps, lineTotalCents: totals.lineTotals[idx], sortOrder: idx })),
    );
  },
});

/** Draft → open. Locks the amounts and posts revenue, tax and receivable to the books. */
export async function issueInTx(ctx: CommandContext, invoiceId: string, opts: { on?: Date } = {}) {
  const { tx, actor, emit } = ctx;
  const [inv] = await tx.execute<{ id: string }>(sql`select id from invoices where id = ${invoiceId} and organization_id = ${actor.organizationId} for update`);
  if (!inv) throw notFound("Invoice");
  const [cur] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (cur.status !== "draft") return { alreadyIssued: true };
  if (cur.totalCents <= 0) throw precondition("An invoice must be for more than $0.");
  const o = await orgInfo(tx, actor.organizationId);
  // `on` is only for history brought in from another system; normal issuing is always today.
  const now = opts.on ?? new Date();
  await tx.update(invoices).set({ status: "open", issuedAt: now }).where(eq(invoices.id, cur.id));
  await post(tx, actor.organizationId, {
    date: localDate(now, o.timezone),
    memo: `Invoice #${cur.number}`,
    sourceType: "invoice",
    sourceId: cur.id,
    sourceEvent: "issued",
    createdBy: actor.userId,
    lines: [
      { account: "ar", debit: cur.totalCents },
      { account: "revenue", credit: cur.subtotalCents - cur.discountCents },
      { account: "hst_payable", credit: cur.taxCents },
    ],
  });
  await emit({ type: "invoice.issued", entityType: "invoice", entityId: cur.id, payload: { number: cur.number, customerId: cur.customerId, totalCents: cur.totalCents, dueDate: cur.dueDate } });
  return { alreadyIssued: false };
}

export const issueInvoice = defineCommand({
  name: "invoices.issue",
  permission: ["invoices.send", "invoices.create"],
  input: z.object({ id: z.uuid() }),
  run: (ctx, input) => issueInTx(ctx, input.id),
});

/** Which before and after look this invoice shows: one from the picker, "none", or blank to follow the business's default. */
export const setInvoiceBeforeAfter = defineCommand({
  name: "invoices.setBeforeAfter",
  permission: "invoices.edit",
  input: z.object({ id: z.uuid(), layout: z.union([z.literal(""), z.literal("none"), z.enum(BA_KEYS)]) }),
  run: async ({ tx, actor }, input) => {
    const res = await tx
      .update(invoices)
      .set({ beforeAfterLayout: input.layout || null })
      .where(and(eq(invoices.id, input.id), eq(invoices.organizationId, actor.organizationId)))
      .returning({ id: invoices.id });
    if (!res.length) throw notFound("Invoice");
  },
});

export const voidInvoice = defineCommand({
  name: "invoices.void",
  permission: "invoices.void",
  input: z.object({ id: z.uuid(), reason: z.string().trim().min(2, "Give a reason").max(500) }),
  run: async ({ tx, actor, emit }, input) => {
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, input.id), eq(invoices.organizationId, actor.organizationId)));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "void") return;
    if (inv.amountPaidCents - inv.amountRefundedCents > 0) {
      const [card] = await tx.select({ id: referralCards.id }).from(referralCards).where(and(eq(referralCards.usedInvoiceId, inv.id), eq(referralCards.status, "used"))).limit(1);
      throw precondition(card ? "A referral card is on this invoice. Undo the card first, then refund any other payments before voiding." : "This invoice has payments. Refund them before voiding.");
    }
    const o = await orgInfo(tx, actor.organizationId);
    await tx.update(invoices).set({ status: "void", voidedAt: new Date(), voidReason: input.reason }).where(eq(invoices.id, inv.id));
    if (inv.issuedAt) {
      await reverse(tx, actor.organizationId, { sourceType: "invoice", sourceId: inv.id, sourceEvent: "issued" }, { date: localDate(new Date(), o.timezone), memo: `Void invoice #${inv.number}: ${input.reason}`, sourceEvent: "voided", createdBy: actor.userId });
    }
    if (inv.jobId) await syncJobPaymentStatus(tx, inv.jobId);
    await emit({ type: "invoice.voided", entityType: "invoice", entityId: inv.id, payload: { reason: input.reason } });
  },
});

/** Recalculates paid/refunded/tip totals and status from the payment records (the source of truth). */
export async function recomputeInvoice(tx: Tx, invoiceId: string) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv) return;
  const [p] = await tx
    .select({
      paid: sql<number>`coalesce(sum(amount_cents) filter (where status = 'succeeded'), 0)::bigint`,
      tips: sql<number>`coalesce(sum(tip_cents) filter (where status = 'succeeded'), 0)::bigint`,
      lastPaid: sql<Date | null>`max(received_at) filter (where status = 'succeeded')`,
    })
    .from(payments)
    .where(eq(payments.invoiceId, invoiceId));
  const [r] = await tx
    .select({ refunded: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::bigint` })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(eq(payments.invoiceId, invoiceId), eq(refunds.status, "succeeded")));
  const paid = Number(p.paid);
  const status = inv.status === "void" || inv.status === "draft" ? inv.status : paid >= inv.totalCents ? "paid" : paid > 0 ? "partially_paid" : "open";
  await tx
    .update(invoices)
    .set({ amountPaidCents: paid, amountRefundedCents: Number(r.refunded), tipCents: Number(p.tips), status, paidAt: status === "paid" ? (inv.paidAt ?? (p.lastPaid ? new Date(p.lastPaid) : new Date())) : null })
    .where(eq(invoices.id, invoiceId));
  if (inv.jobId) await syncJobPaymentStatus(tx, inv.jobId);
}

export async function syncJobPaymentStatus(tx: Tx, jobId: string) {
  const rows = await tx.select().from(invoices).where(and(eq(invoices.jobId, jobId), ne(invoices.status, "void")));
  const total = rows.reduce((s, i) => s + i.totalCents, 0);
  const paid = rows.reduce((s, i) => s + i.amountPaidCents, 0);
  const refunded = rows.reduce((s, i) => s + i.amountRefundedCents, 0);
  const status = paid > 0 && refunded >= paid ? "refunded" : total > 0 && paid >= total ? "paid" : paid > 0 ? "partial" : "unpaid";
  await tx.update(jobs).set({ paymentStatus: status }).where(eq(jobs.id, jobId));
}

// ---------- Sending ----------

export async function sendInvoiceEmail(actor: Actor, id: string, opts: { reminder?: boolean; to?: string } = {}) {
  const inv = await getInvoice(actor, id);
  if (inv.invoice.status === "void") return { ok: false as const, message: "This invoice is void." };
  if (inv.invoice.status === "draft") {
    const r = await issueInvoice(actor, { id });
    if (!r.ok) return { ok: false as const, message: r.error.message };
  }
  const to = opts.to ?? inv.customer.email;
  if (!to) return { ok: false as const, message: "This customer has no email address." };
  const fresh = await getInvoice(actor, id);
  const i = fresh.invoice;
  const balance = i.totalCents - i.amountPaidCents;
  const url = invoicePublicUrl(i.publicToken);
  const mail = await sendEmail({
    organizationId: actor.organizationId,
    to,
    subject: opts.reminder ? `Reminder: invoice #${i.number} from ${actor.organizationName}` : `Invoice #${i.number} from ${actor.organizationName}`,
    category: opts.reminder ? "invoice.reminder" : "invoice",
    entityType: "invoice",
    entityId: id,
    html: emailLayout({
      businessName: actor.organizationName,
      heading: opts.reminder ? "A friendly reminder" : "Your invoice",
      bodyHtml: `<p>Hi ${escapeHtml(fresh.customer.displayName.split(" ")[0])},</p><p>${opts.reminder ? "This is a reminder that" : "Here's"} invoice #${i.number} for <strong>${formatMoney(i.totalCents)}</strong>${balance !== i.totalCents ? ` (balance ${formatMoney(balance)})` : ""}${i.dueDate ? `, due ${escapeHtml(i.dueDate)}` : ""}.</p><p>You can view it and pay online.</p>`,
      action: { label: balance > 0 ? "View & pay invoice" : "View invoice", url },
    }),
    text: `Invoice #${i.number}: ${url}`,
  });
  if (mail.status !== "sent") return { ok: false as const, message: mail.status === "not_sent" ? "Email isn't connected, so nothing was sent. Copy the link and send it yourself." : `The email failed: ${mail.error}` };
  await markInvoiceSent(actor, { id, reminder: !!opts.reminder });
  return { ok: true as const, message: opts.reminder ? "Reminder sent" : "Invoice emailed" };
}

export const markInvoiceSent = defineCommand({
  name: "invoices.markSent",
  permission: "invoices.send",
  input: z.object({ id: z.uuid(), reminder: z.boolean().default(false) }),
  run: async (ctx, input) => {
    const { tx, actor, emit } = ctx;
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, input.id), eq(invoices.organizationId, actor.organizationId)));
    if (!inv) throw notFound("Invoice");
    if (inv.status === "draft") await issueInTx(ctx, inv.id);
    await tx
      .update(invoices)
      .set(input.reminder ? { lastReminderAt: new Date(), remindersSent: inv.remindersSent + 1 } : { sentAt: inv.sentAt ?? new Date() })
      .where(eq(invoices.id, inv.id));
    await emit({ type: input.reminder ? "invoice.reminder_sent" : "invoice.sent", entityType: "invoice", entityId: inv.id });
  },
});

// ---------- Queries ----------

const balanceExpr = sql<number>`(${invoices.totalCents} - ${invoices.amountPaidCents})`;

export async function listInvoices(actor: Actor, f: { q?: string; status?: string; customerId?: string; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(f.pageSize ?? 50, 200);
  const page = Math.max(1, f.page ?? 1);
  return query(actor, "invoices.view", async (tx) => {
    const today = format(new Date(), "yyyy-MM-dd");
    const conds: (SQL | undefined)[] = [eq(invoices.organizationId, actor.organizationId)];
    if (f.status === "unpaid") conds.push(inArray(invoices.status, ["open", "partially_paid"]));
    else if (f.status === "overdue") conds.push(inArray(invoices.status, ["open", "partially_paid"]), lt(invoices.dueDate, today));
    else if (f.status) conds.push(eq(invoices.status, f.status as never));
    if (f.customerId) conds.push(eq(invoices.customerId, f.customerId));
    if (f.q?.trim()) {
      const q = f.q.trim();
      conds.push(or(ilike(customers.displayName, `%${q}%`), /^#?\d+$/.test(q) ? eq(invoices.number, Number(q.replace("#", ""))) : undefined));
    }
    const where = and(...conds);
    const rows = await tx
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        customerId: invoices.customerId,
        customerName: customers.displayName,
        jobId: invoices.jobId,
        issuedAt: invoices.issuedAt,
        dueDate: invoices.dueDate,
        totalCents: invoices.totalCents,
        amountPaidCents: invoices.amountPaidCents,
        amountRefundedCents: invoices.amountRefundedCents,
        balanceCents: balanceExpr,
        createdAt: invoices.createdAt,
      })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(where)
      .orderBy(desc(invoices.number))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId)).where(where);
    const [sum] = await tx
      .select({
        outstanding: sql<number>`coalesce(sum(${balanceExpr}) filter (where ${invoices.status} in ('open','partially_paid')), 0)::bigint`,
        overdue: sql<number>`coalesce(sum(${balanceExpr}) filter (where ${invoices.status} in ('open','partially_paid') and ${invoices.dueDate} < ${today}), 0)::bigint`,
        overdueCount: sql<number>`count(*) filter (where ${invoices.status} in ('open','partially_paid') and ${invoices.dueDate} < ${today})::int`,
        drafts: sql<number>`count(*) filter (where ${invoices.status} = 'draft')::int`,
      })
      .from(invoices)
      .where(eq(invoices.organizationId, actor.organizationId));
    return {
      rows: rows.map((r) => ({ ...r, balanceCents: Number(r.balanceCents), overdue: !!r.dueDate && r.dueDate < today && ["open", "partially_paid"].includes(r.status) })),
      total,
      page,
      pageSize,
      summary: { outstandingCents: Number(sum.outstanding), overdueCents: Number(sum.overdue), overdueCount: sum.overdueCount, drafts: sum.drafts },
    };
  });
}

export async function getInvoice(actor: Actor, id: string) {
  return query(actor, "invoices.view", async (tx) => {
    const [row] = await tx
      .select({ invoice: invoices, customer: customers, address: addresses, createdByName: user.name })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .leftJoin(addresses, eq(addresses.id, invoices.addressId))
      .leftJoin(user, eq(user.id, invoices.createdBy))
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, actor.organizationId)));
    if (!row) throw notFound("Invoice");
    const [items, pays] = await Promise.all([
      tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id)).orderBy(asc(invoiceItems.sortOrder)),
      tx.select({ payment: payments, recordedByName: user.name }).from(payments).leftJoin(user, eq(user.id, payments.recordedBy)).where(eq(payments.invoiceId, id)).orderBy(desc(payments.createdAt)),
    ]);
    const refundRows = pays.length
      ? await tx.select().from(refunds).where(inArray(refunds.paymentId, pays.map((p) => p.payment.id))).orderBy(desc(refunds.createdAt))
      : [];
    return { ...row, items, payments: pays, refunds: refundRows, publicUrl: invoicePublicUrl(row.invoice.publicToken), balanceCents: row.invoice.totalCents - row.invoice.amountPaidCents };
  });
}

/** Customer-facing: invoice by public token. Marks it viewed. */
export async function getPublicInvoice(token: string) {
  const db = systemDb();
  const [row] = await db
    .select({ invoice: invoices, org: organizations, customer: customers, address: addresses })
    .from(invoices)
    .innerJoin(organizations, eq(organizations.id, invoices.organizationId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .leftJoin(addresses, eq(addresses.id, invoices.addressId))
    .where(eq(invoices.publicToken, token));
  if (!row || row.invoice.status === "draft") return null;
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, row.invoice.id)).orderBy(asc(invoiceItems.sortOrder));
  if (!row.invoice.viewedAt) {
    await markViewed.orThrow(systemActor(row.org), { id: row.invoice.id });
  }
  return { ...row, items, balanceCents: row.invoice.totalCents - row.invoice.amountPaidCents };
}

const markViewed = defineCommand({
  name: "invoices.markViewed",
  permission: null,
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, emit }, input) => {
    const res = await tx.update(invoices).set({ viewedAt: new Date() }).where(and(eq(invoices.id, input.id), isNull(invoices.viewedAt))).returning({ id: invoices.id });
    if (res.length) await emit({ type: "invoice.viewed", entityType: "invoice", entityId: input.id });
  },
});

export function assertInvoiceInput(v: unknown) {
  if (!v) throw invalid("Missing invoice");
}

export async function invoiceForJob(actor: Actor, jobId: string) {
  return query(actor, null, async (tx) => {
    const [row] = await tx
      .select({ id: invoices.id, number: invoices.number, status: invoices.status, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents })
      .from(invoices)
      .where(and(eq(invoices.jobId, jobId), eq(invoices.organizationId, actor.organizationId), ne(invoices.status, "void")))
      .limit(1);
    return row ?? null;
  });
}

/** Finished jobs nobody has invoiced yet, oldest first: what "Invoice all" would bill. */
export async function unbilledJobs(actor: Actor) {
  return query(actor, "invoices.create", (tx) =>
    tx
      .select({ id: jobs.id, number: jobs.number, title: jobs.title, totalCents: jobs.totalCents, completedAt: jobs.completedAt, customerId: customers.id, customer: customers.displayName, email: customers.email })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .where(
        and(
          eq(jobs.organizationId, actor.organizationId),
          eq(jobs.status, "completed"),
          isNull(jobs.deletedAt),
          sql`${q(jobs.totalCents)} > 0`,
          sql`not exists (select 1 from invoices i where i.job_id = ${q(jobs.id)} and i.status <> 'void')`,
          // Jobs brought in from another CRM were billed there (or not at all); don't ask to bill them again.
          sql`not exists (select 1 from import_refs r where r.entity_id = ${q(jobs.id)} and r.kind = 'job')`,
        ),
      )
      .orderBy(asc(jobs.completedAt))
      .limit(500),
  );
}

/** Invoice each job; optionally email each one. One bad job never stops the rest. */
export async function invoiceJobsInBatch(actor: Actor, jobIds: string[], email: boolean) {
  const out = { created: 0, emailed: 0, problems: [] as string[] };
  for (const jobId of jobIds.slice(0, 500)) {
    const r = await createInvoiceFromJob(actor, { jobId });
    if (!r.ok) {
      out.problems.push(r.error.message);
      continue;
    }
    out.created++;
    if (email) {
      const s = await sendInvoiceEmail(actor, r.data.id);
      if (s.ok) out.emailed++;
      else out.problems.push(`#${r.data.number}: ${s.message}`);
    } else {
      await issueInvoice(actor, { id: r.data.id });
    }
  }
  return out;
}
