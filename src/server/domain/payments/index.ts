import "server-only";
import { orgForStripeAccount, recordCardSale } from "../vending/card-feed";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { customerPaymentProfiles, customers, disputes, invoices, organizations, payments, refunds, user, webhookEvents } from "@/server/db/schema";
import { paymentProvider, type ProviderEvent } from "@/server/integrations/payments";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { localParts } from "../scheduling";
import { defineCommand, query } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { moneyInput, optText } from "../_core/schemas";
import { depositAccountFor, post } from "../ledger";
import { invoicePublicUrl, issueInTx, recomputeInvoice } from "../invoices";

async function tzOf(tx: Tx, orgId: string) {
  const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
  return o.tz;
}

async function emitRaw(tx: Tx, orgId: string, type: string, entityType: string, entityId: string, payload: Record<string, unknown>, actorUserId: string | null = null) {
  await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload, actor_user_id) values (${orgId}, ${type}, ${entityType}, ${entityId}, ${JSON.stringify(payload)}::jsonb, ${actorUserId})`);
}

/** Books a succeeded payment: deposit account ← amount + tip; receivable and tips owed reduced/increased. */
async function postPayment(tx: Tx, orgId: string, p: typeof payments.$inferSelect, invoiceNumber: number | null) {
  const tz = await tzOf(tx, orgId);
  const deposit = depositAccountFor(p.provider, p.method);
  await post(tx, orgId, {
    date: localParts(p.receivedAt ?? new Date(), tz).date,
    memo: `Payment${invoiceNumber ? ` on invoice #${invoiceNumber}` : ""} (${p.method})`,
    sourceType: "payment",
    sourceId: p.id,
    sourceEvent: "succeeded",
    createdBy: p.recordedBy,
    lines: [
      { account: deposit, debit: p.amountCents + p.tipCents },
      { account: "ar", credit: p.amountCents },
      { account: "tips_payable", credit: p.tipCents },
    ],
  });
  if (p.feeCents > 0) {
    await post(tx, orgId, {
      date: localParts(p.receivedAt ?? new Date(), tz).date,
      memo: "Card processing fee",
      sourceType: "payment",
      sourceId: p.id,
      sourceEvent: "fee",
      lines: [
        { account: "fees", debit: p.feeCents },
        { account: deposit, credit: p.feeCents },
      ],
    });
  }
}

/** Books a refund: reverses revenue (via the contra account) and the tax portion, paid out of the deposit account. */
async function postRefund(tx: Tx, orgId: string, r: typeof refunds.$inferSelect, eventKey = "succeeded") {
  const [p] = await tx.select().from(payments).where(eq(payments.id, r.paymentId));
  const [inv] = p.invoiceId ? await tx.select().from(invoices).where(eq(invoices.id, p.invoiceId)) : [];
  const tax = inv && inv.totalCents > 0 ? Math.round((r.amountCents * inv.taxCents) / inv.totalCents) : 0;
  const tz = await tzOf(tx, orgId);
  await post(tx, orgId, {
    date: localParts(r.refundedAt ?? new Date(), tz).date,
    memo: `Refund${inv ? ` on invoice #${inv.number}` : ""}${r.reason ? `: ${r.reason}` : ""}`,
    sourceType: "refund",
    sourceId: r.id,
    sourceEvent: eventKey,
    createdBy: r.createdBy,
    lines: [
      { account: "refunds", debit: r.amountCents - tax },
      { account: "hst_payable", debit: tax },
      { account: depositAccountFor(p.provider, p.method), credit: r.amountCents },
    ],
  });
}

// ---------- Manual payments ----------

export const recordPayment = defineCommand({
  name: "payments.record",
  permission: "payments.collect",
  input: z.object({
    invoiceId: z.uuid(),
    amount: moneyInput,
    tip: moneyInput.optional().default(0),
    method: z.enum(["cash", "etransfer", "cheque", "card", "other"]),
    reference: optText(200),
    receivedOn: z.union([z.iso.date(), z.literal("")]).optional(),
  }),
  run: async (ctx, input) => {
    const { tx, actor, emit } = ctx;
    const [lock] = await tx.execute<{ id: string }>(sql`select id from invoices where id = ${input.invoiceId} and organization_id = ${actor.organizationId} for update`);
    if (!lock) throw notFound("Invoice");
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId));
    if (inv.status === "void") throw precondition("This invoice is void.");
    if (inv.status === "draft") await issueInTx(ctx, inv.id);
    if (input.amount <= 0 && (input.tip ?? 0) <= 0) throw invalid("Enter an amount", { amount: ["Enter an amount"] });
    const balance = inv.totalCents - inv.amountPaidCents;
    if (input.amount > balance) throw invalid(`That's more than the balance of $${(balance / 100).toFixed(2)}.`, { amount: ["More than the balance"] });
    const receivedAt = input.receivedOn ? new Date(`${input.receivedOn}T12:00:00Z`) : new Date();
    const [p] = await tx
      .insert(payments)
      .values({
        organizationId: actor.organizationId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        provider: "manual",
        method: input.method,
        status: "succeeded",
        amountCents: input.amount,
        tipCents: input.tip ?? 0,
        reference: input.reference,
        receivedAt,
        recordedBy: actor.userId,
      })
      .returning();
    await postPayment(tx, actor.organizationId, p, inv.number);
    await recomputeInvoice(tx, inv.id);
    await emit({ type: "payment.received", entityType: "payment", entityId: p.id, payload: { invoiceId: inv.id, customerId: inv.customerId, amountCents: p.amountCents, tipCents: p.tipCents, method: p.method } });
    return { id: p.id };
  },
});

// ---------- Refunds ----------

export const refundPayment = defineCommand({
  name: "payments.refund",
  permission: "payments.refund",
  input: z.object({ paymentId: z.uuid(), amount: moneyInput, reason: z.string().trim().min(2, "Give a reason").max(500) }),
  run: async ({ tx, actor, emit }, input) => {
    const [lock] = await tx.execute<{ id: string }>(sql`select id from payments where id = ${input.paymentId} and organization_id = ${actor.organizationId} for update`);
    if (!lock) throw notFound("Payment");
    const [p] = await tx.select().from(payments).where(eq(payments.id, input.paymentId));
    if (p.status !== "succeeded") throw precondition("Only completed payments can be refunded.");
    if (p.provider === "manual" && p.reference?.startsWith("Gift certificate ")) {
      throw precondition("This payment was made with a gift certificate. Void the invoice or adjust it instead; the certificate's value isn't paid back as money.");
    }
    if (p.provider === "manual" && p.reference?.startsWith("Referral card ")) {
      throw precondition("This payment is a referral card discount, not money received. Use \"Undo referral card\" on the invoice instead.");
    }
    const [{ already }] = await tx
      .select({ already: sql<number>`coalesce(sum(amount_cents), 0)::bigint` })
      .from(refunds)
      .where(and(eq(refunds.paymentId, p.id), inArray(refunds.status, ["pending", "succeeded"])));
    const refundable = p.amountCents - Number(already);
    if (input.amount <= 0) throw invalid("Enter an amount", { amount: ["Enter an amount"] });
    if (input.amount > refundable) throw invalid(`You can refund up to $${(refundable / 100).toFixed(2)} on this payment.`, { amount: ["Too much"] });

    let status: "pending" | "succeeded" | "failed" | "canceled" = "succeeded";
    let providerRef: string | null = null;
    if (p.provider === "stripe") {
      if (!p.providerRef) throw precondition("This card payment has no Stripe reference.");
      const res = await paymentProvider().refund(p.providerRef, input.amount, input.reason, p.providerAccount);
      status = res.status;
      providerRef = res.ref;
    }
    const [r] = await tx
      .insert(refunds)
      .values({ organizationId: actor.organizationId, paymentId: p.id, amountCents: input.amount, reason: input.reason, status, providerRef, refundedAt: status === "succeeded" ? new Date() : null, createdBy: actor.userId })
      .onConflictDoNothing({ target: refunds.providerRef })
      .returning();
    const refund = r ?? (await tx.select().from(refunds).where(eq(refunds.providerRef, providerRef!)))[0];
    if (refund.status === "succeeded") await postRefund(tx, actor.organizationId, refund);
    if (p.invoiceId) await recomputeInvoice(tx, p.invoiceId);
    await emit({ type: status === "succeeded" ? "payment.refunded" : "payment.refund_pending", entityType: "payment", entityId: p.id, payload: { amountCents: input.amount, reason: input.reason, customerId: p.customerId } });
    return { id: refund.id, status: refund.status };
  },
});

// ---------- Card checkout (public) ----------

/**
 * Which Stripe account takes a business's card payments: its own connected account once Stripe has enabled
 * charges on it; the platform's own account only for the platform owner's business (billing "exempt").
 * Anyone else can't take cards until they connect Stripe — their money must never land in someone else's account.
 */
export function cardAccountFor(org: { billingStatus: string; stripeAccountId: string | null; stripeChargesEnabled: boolean }): { account: string | null } | null {
  if (!paymentProvider().isConfigured()) return null;
  if (org.stripeAccountId && org.stripeChargesEnabled) return { account: org.stripeAccountId };
  // Straight into the platform's account only when the platform's own webhook is set up, or the payment would never be marked paid.
  // Until its own connected account is finished, the platform owner's business keeps using the platform account.
  if (org.billingStatus === "exempt" && (paymentProvider().takesPlatformPayments?.() ?? true)) return { account: null };
  return null;
}

/** `part` asks for less than the whole balance, like a deposit, and sends them back to the page they came from. */
export async function startCardCheckout(token: string, tipCents: number, opts: { saveCard: boolean; part?: { amountCents: number; backTo: string } }) {
  const provider = paymentProvider();
  const db = systemDb();
  const [row] = await db
    .select({ invoice: invoices, customer: customers, org: organizations })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(organizations, eq(organizations.id, invoices.organizationId))
    .where(eq(invoices.publicToken, token));
  if (!row || row.invoice.status === "draft" || row.invoice.status === "void") throw notFound("Invoice");
  const acct = cardAccountFor(row.org);
  if (!acct) throw precondition("Online card payments aren't set up yet. Please pay another way.");
  const balance = row.invoice.totalCents - row.invoice.amountPaidCents;
  if (balance <= 0) throw precondition("This invoice is already paid.");
  if (tipCents < 0 || tipCents > Math.max(balance, 50_000)) throw invalid("Choose a valid tip.");
  const amountCents = Math.min(balance, opts.part?.amountCents ?? balance);
  if (amountCents <= 0) throw precondition("This is already paid.");
  const url = opts.part?.backTo ?? invoicePublicUrl(token);
  const session = await provider.createCheckout({
    organizationId: row.org.id,
    invoiceId: row.invoice.id,
    invoiceNumber: row.invoice.number,
    customerId: row.customer.id,
    customerEmail: row.customer.email,
    amountCents,
    tipCents,
    currency: row.org.currency,
    description: `${row.org.name} — invoice #${row.invoice.number}`,
    successUrl: `${url}?checkout=success`,
    cancelUrl: `${url}?checkout=cancelled`,
    saveCard: opts.saveCard,
    stripeAccount: acct.account,
  });
  // A pending record so staff can see the attempt. It only becomes "succeeded" from a verified webhook.
  await withSystemTenant({ organizationId: row.org.id }, (tx) =>
    tx
      .insert(payments)
      .values({ organizationId: row.org.id, invoiceId: row.invoice.id, customerId: row.customer.id, provider: "stripe", method: "card", status: "pending", amountCents, tipCents, providerCheckoutRef: session.ref, providerAccount: acct.account })
      .onConflictDoNothing(),
  );
  return session.url;
}

/** Records a card payment that already went through, on an invoice made for it, and books it. Refunds then work as on any invoice. */
export async function recordPaidCheckout(tx: Tx, orgId: string, v: { invoiceId: string; amountCents: number; paymentRef: string; checkoutRef: string | null; account: string | null; at: Date }) {
  const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, v.invoiceId), eq(invoices.organizationId, orgId)));
  if (!inv) throw notFound("Invoice");
  const [p] = await tx
    .insert(payments)
    .values({ organizationId: orgId, invoiceId: inv.id, customerId: inv.customerId, provider: "stripe", method: "card", status: "succeeded", amountCents: v.amountCents, providerRef: v.paymentRef, providerCheckoutRef: v.checkoutRef, providerAccount: v.account, receivedAt: v.at })
    .returning();
  await postPayment(tx, orgId, p, inv.number);
  await recomputeInvoice(tx, inv.id);
  await emitRaw(tx, orgId, "payment.received", "payment", p.id, { invoiceId: inv.id, customerId: inv.customerId, amountCents: p.amountCents, tipCents: 0, method: "card" });
  return p;
}

// ---------- Webhooks ----------

/**
 * Store and apply a verified provider event exactly once. Re-delivered events are acknowledged without effect.
 * Returns what happened, for logging and tests.
 */
export async function handleProviderEvent(provider: "stripe", eventId: string, type: string, payload: unknown, ev: ProviderEvent, account: string | null = null): Promise<"processed" | "duplicate" | "ignored"> {
  const db = systemDb();
  const inserted = await db
    .insert(webhookEvents)
    .values({ provider, eventId, type, payload: payload as object })
    .onConflictDoNothing()
    .returning({ id: webhookEvents.id });
  if (!inserted.length) {
    const [prev] = await db.select().from(webhookEvents).where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId)));
    if (prev?.processedAt) return "duplicate";
  }
  try {
    const orgId = await applyEvent(ev, account);
    await db.update(webhookEvents).set({ processedAt: new Date(), organizationId: orgId, attempts: sql`${webhookEvents.attempts} + 1`, error: null }).where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId)));
    scheduleEventProcessing();
    return ev.kind === "ignored" ? "ignored" : "processed";
  } catch (e) {
    await db.update(webhookEvents).set({ attempts: sql`${webhookEvents.attempts} + 1`, error: e instanceof Error ? e.message : String(e) }).where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId)));
    throw e;
  }
}

async function applyEvent(ev: ProviderEvent, account: string | null): Promise<string | null> {
  const db = systemDb();
  if (ev.kind === "ignored") return null;
  if (ev.kind === "account.updated") {
    const [o] = await db.update(organizations).set({ stripeChargesEnabled: ev.chargesEnabled, stripeDetailsSubmitted: ev.detailsSubmitted }).where(eq(organizations.stripeAccountId, ev.accountId)).returning({ id: organizations.id });
    return o?.id ?? null;
  }

  if (ev.kind === "subscription.changed") {
    const { syncByRef } = await import("../outbound/subscriptions");
    return syncByRef(ev.subscriptionRef, account);
  }

  if (ev.kind === "terminal.sale") {
    const orgId = await orgForStripeAccount(account);
    if (!orgId) return null;
    await recordCardSale({ organizationId: orgId, source: "stripe_terminal", externalRef: ev.chargeRef, readerId: ev.readerId, machineCode: ev.machineCode, amountCents: ev.amountCents, at: ev.at });
    return orgId;
  }

  if (ev.kind === "payment.succeeded" && ev.giftCertificateId) {
    // A gift certificate bought on the business's website, not tied to an invoice.
    const { completeGiftPurchase } = await import("../gift-certificates/online");
    return completeGiftPurchase({ giftCertificateId: ev.giftCertificateId, account, paymentRef: ev.paymentRef, checkoutRef: ev.checkoutRef, amountCents: ev.amountCents, currency: ev.currency, at: ev.at });
  }

  if (ev.kind === "payment.succeeded" && ev.orderId) {
    // Something bought in the agency's shop. Its invoice is made now that it's paid.
    const { completeOrder } = await import("../outbound/orders");
    return completeOrder({ orderId: ev.orderId, subscriptionRef: ev.subscriptionRef ?? null, account, paymentRef: ev.paymentRef, checkoutRef: ev.checkoutRef, amountCents: ev.amountCents, currency: ev.currency, at: ev.at });
  }

  if (ev.kind === "payment.succeeded" || ev.kind === "payment.failed") {
    // Find the payment by checkout or payment reference; fall back to the invoice from metadata.
    const [existing] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.provider, "stripe"), ev.checkoutRef ? sql`(${payments.providerCheckoutRef} = ${ev.checkoutRef} or ${payments.providerRef} = ${ev.paymentRef})` : eq(payments.providerRef, ev.paymentRef)))
      .limit(1);
    const orgId = existing?.organizationId ?? ev.organizationId;
    const invoiceId = existing?.invoiceId ?? ev.invoiceId;
    if (!orgId || !invoiceId) return null;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    if (!org) return null;
    // The event must come from the Stripe account that business actually takes payments on.
    const route = existing ? { account: existing.providerAccount ?? null } : cardAccountFor(org);
    if (!route || route.account !== account) return null;
    await withSystemTenant({ organizationId: orgId }, async (tx) => {
      const [lock] = await tx.execute<{ id: string }>(sql`select id from invoices where id = ${invoiceId} and organization_id = ${orgId} for update`);
      if (!lock) return;
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
      let pay = existing;
      if (!pay) {
        [pay] = await tx
          .insert(payments)
          .values({ organizationId: orgId, invoiceId, customerId: inv.customerId, provider: "stripe", method: "card", status: "pending", amountCents: ev.amountCents, tipCents: ev.kind === "payment.succeeded" ? ev.tipCents : 0, providerRef: ev.paymentRef, providerCheckoutRef: ev.checkoutRef })
          .onConflictDoNothing()
          .returning();
        if (!pay) [pay] = await tx.select().from(payments).where(and(eq(payments.provider, "stripe"), eq(payments.providerRef, ev.paymentRef)));
      }
      if (ev.kind === "payment.succeeded") {
        if (pay.status === "succeeded") return;
        const [updated] = await tx
          .update(payments)
          .set({ status: "succeeded", providerRef: ev.paymentRef, amountCents: ev.amountCents, tipCents: ev.tipCents, feeCents: ev.feeCents ?? 0, receivedAt: ev.at, failureReason: null })
          .where(eq(payments.id, pay.id))
          .returning();
        await postPayment(tx, orgId, updated, inv.number);
        await recomputeInvoice(tx, invoiceId);
        if (ev.providerCustomerId) {
          await tx
            .insert(customerPaymentProfiles)
            .values({ organizationId: orgId, customerId: inv.customerId, provider: "stripe", providerCustomerId: ev.providerCustomerId, defaultPaymentMethodId: ev.paymentMethodId ?? null, brand: ev.card?.brand, last4: ev.card?.last4, expMonth: ev.card?.expMonth, expYear: ev.card?.expYear, consentedAt: ev.at, consentText: "Customer chose to save their card at checkout." })
            .onConflictDoUpdate({ target: [customerPaymentProfiles.customerId, customerPaymentProfiles.provider], set: { providerCustomerId: ev.providerCustomerId, updatedAt: new Date() } });
          await tx.update(customers).set({ cardOnFile: true }).where(eq(customers.id, inv.customerId));
        }
        await emitRaw(tx, orgId, "payment.received", "payment", pay.id, { invoiceId, customerId: inv.customerId, amountCents: ev.amountCents, tipCents: ev.tipCents, method: "card" });
      } else {
        if (pay.status === "succeeded") return; // never downgrade a confirmed payment
        await tx.update(payments).set({ status: "failed", providerRef: ev.paymentRef, failureReason: ev.reason }).where(eq(payments.id, pay.id));
        await emitRaw(tx, orgId, "payment.failed", "payment", pay.id, { invoiceId, customerId: inv.customerId, reason: ev.reason });
      }
    });
    return orgId;
  }

  if (ev.kind === "refund.updated" || ev.kind === "dispute.updated") {
    // A gift certificate sold online isn't tied to an invoice payment: take the money back off the certificate itself.
    const { reverseGiftPurchase } = await import("../gift-certificates/online");
    const amountCents = ev.kind === "refund.updated" ? (ev.status === "succeeded" ? ev.amountCents : 0) : ["needs_response", "under_review", "lost"].includes(ev.status) ? ev.amountCents : 0;
    const gift = await reverseGiftPurchase({ paymentRef: ev.paymentRef, account, key: ev.kind === "refund.updated" ? `re:${ev.refundRef}` : `dp:${ev.disputeRef}`, amountCents, at: ev.at });
    if (gift) return gift.orgId;
  }

  if (ev.kind === "refund.updated") {
    const [pay] = await db.select().from(payments).where(and(eq(payments.provider, "stripe"), eq(payments.providerRef, ev.paymentRef)));
    if (!pay || (pay.providerAccount ?? null) !== account) return null;
    await withSystemTenant({ organizationId: pay.organizationId }, async (tx) => {
      let [r] = await tx.select().from(refunds).where(eq(refunds.providerRef, ev.refundRef));
      if (!r) {
        // Refund issued from the Stripe dashboard
        [r] = await tx
          .insert(refunds)
          .values({ organizationId: pay.organizationId, paymentId: pay.id, amountCents: ev.amountCents, reason: "Refunded in Stripe", status: ev.status, providerRef: ev.refundRef, refundedAt: ev.status === "succeeded" ? ev.at : null })
          .returning();
      } else if (r.status !== ev.status) {
        [r] = await tx.update(refunds).set({ status: ev.status, refundedAt: ev.status === "succeeded" ? (r.refundedAt ?? ev.at) : r.refundedAt }).where(eq(refunds.id, r.id)).returning();
      }
      if (r.status === "succeeded") await postRefund(tx, pay.organizationId, r);
      if (pay.invoiceId) await recomputeInvoice(tx, pay.invoiceId);
      if (r.status === "succeeded") await emitRaw(tx, pay.organizationId, "payment.refunded", "payment", pay.id, { amountCents: r.amountCents, customerId: pay.customerId });
    });
    return pay.organizationId;
  }

  if (ev.kind === "dispute.updated") {
    const [pay] = await db.select().from(payments).where(and(eq(payments.provider, "stripe"), eq(payments.providerRef, ev.paymentRef)));
    if (!pay || (pay.providerAccount ?? null) !== account) return null;
    await withSystemTenant({ organizationId: pay.organizationId }, async (tx) => {
      const [prior] = await tx.select().from(disputes).where(eq(disputes.providerRef, ev.disputeRef));
      const [d] = await tx
        .insert(disputes)
        .values({ organizationId: pay.organizationId, paymentId: pay.id, providerRef: ev.disputeRef, status: ev.status, reason: ev.reason, amountCents: ev.amountCents, evidenceDueBy: ev.evidenceDueBy, closedAt: ev.closed ? ev.at : null })
        .onConflictDoUpdate({ target: disputes.providerRef, set: { status: ev.status, evidenceDueBy: ev.evidenceDueBy, closedAt: ev.closed ? ev.at : null, updatedAt: new Date() } })
        .returning();
      if (!prior) await emitRaw(tx, pay.organizationId, "payment.disputed", "payment", pay.id, { disputeId: d.id, amountCents: ev.amountCents, reason: ev.reason, customerId: pay.customerId });
      if (ev.closed && ev.status === "lost") {
        // Money was taken back by the bank: book it like a refund.
        const fake = { id: d.id, organizationId: pay.organizationId, paymentId: pay.id, amountCents: ev.amountCents, reason: "Dispute lost", status: "succeeded" as const, providerRef: null, refundedAt: ev.at, createdBy: null, createdAt: ev.at, updatedAt: ev.at };
        await postRefund(tx, pay.organizationId, fake, "dispute_lost");
        await emitRaw(tx, pay.organizationId, "payment.dispute_lost", "payment", pay.id, { amountCents: ev.amountCents });
      }
    });
    return pay.organizationId;
  }
  return null;
}

// ---------- Queries ----------

export async function listPayments(actor: Actor, f: { from?: Date; to?: Date; status?: string; method?: string; page?: number } = {}) {
  const pageSize = 50;
  const page = Math.max(1, f.page ?? 1);
  return query(actor, "payments.view", async (tx) => {
    const conds: (SQL | undefined)[] = [eq(payments.organizationId, actor.organizationId)];
    if (f.from) conds.push(gte(payments.createdAt, f.from));
    if (f.to) conds.push(lt(payments.createdAt, f.to));
    if (f.status) conds.push(eq(payments.status, f.status as never));
    if (f.method) conds.push(eq(payments.method, f.method as never));
    const where = and(...conds);
    const rows = await tx
      .select({
        payment: payments,
        customerName: customers.displayName,
        invoiceNumber: invoices.number,
        recordedByName: user.name,
        refunded: sql<number>`coalesce((select sum(r.amount_cents) from refunds r where r.payment_id = ${payments.id} and r.status = 'succeeded'), 0)::bigint`,
        disputed: sql<string | null>`(select d.status from disputes d where d.payment_id = ${q(payments.id)} order by d.opened_at desc limit 1)`,
      })
      .from(payments)
      .innerJoin(customers, eq(customers.id, payments.customerId))
      .leftJoin(invoices, eq(invoices.id, payments.invoiceId))
      .leftJoin(user, eq(user.id, payments.recordedBy))
      .where(where)
      .orderBy(desc(payments.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(payments).where(where);
    return { rows: rows.map((r) => ({ ...r, refunded: Number(r.refunded) })), total, page, pageSize };
  });
}

export function _systemActorForTests(org: { id: string; name: string; timezone: string; currency: string }) {
  return systemActor(org);
}
