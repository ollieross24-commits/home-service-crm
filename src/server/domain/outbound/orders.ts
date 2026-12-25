import "server-only";
import { z } from "zod";
import { and, asc, count, desc, eq, gt, ilike, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { courseMembers, courses, invoices, organizations, outboundBookingTypes, outboundBookings, outboundCoupons, outboundEmails, outboundOrders, outboundPayRequests, outboundProducts, outboundProspects, outboundShops, outboundSubscriptions } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { formatInTz } from "@/lib/dates";
import { escapeHtml } from "@/lib/html";
import { DEFAULT_STYLE } from "@/lib/landing-pages";
import { formatMoney } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { firstNameOf } from "@/lib/outbound";
import { BACK, HOLD_MINUTES, MAX_CHARGE, MAX_EACH, MAX_LINES, MIN_CHARGE, cleanCode, laterSum, orderSum, withShipping, type Coupon, type Every, type OrderLine } from "@/lib/shop";
import { choiceName, itemKey } from "@/lib/shop-options";
import { signId, readSignedId } from "@/server/security/signed";
import { rateLimit } from "@/server/security/rate-limit";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { paymentProvider, type SubscriptionState } from "@/server/integrations/payments";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { systemActor, type Actor } from "../_core/actor";
import { defineCommand, type CommandContext } from "../_core/command";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { enroll, learnUrl, sendCourseLink } from "../courses";
import { createCustomerInTx, findDuplicatesTx } from "../customers";
import { createInvoice, invoicePublicUrl, issueInTx } from "../invoices";
import { notifyAboutProspect } from "../notifications";
import { cardAccountFor, recordPaidCheckout } from "../payments";
import { announcePaid, confirmTime, holdTime, manageUrl, priceOf, releaseTime, type publicBookingInput } from "./bookings";
import { changeTags } from "./contacts";
import { agencyQuery, assertAgency, liveAgency, recordActivity, visitorCtx } from "./gate";
import { adInput, fromAd, intakeProspect, plainName } from "./intake";
import { payPath } from "./pay-links";
import { heldNow, leftOf, shopFace, taxOn, type Product } from "./shop";

/**
 * Buying something. An order waits until Stripe itself says it was paid; only then does it get a number, an invoice, a
 * line in the books and whatever the buyer is due. Nothing a browser sends is believed: prices, stock and coupons are
 * looked up again, and only the checkout that belongs to an order can mark it paid.
 */
const O = outboundOrders;
const P = outboundProducts;
const C = outboundCoupons;
const S = outboundSubscriptions;
const A = outboundPayRequests;
export type Subscription = typeof S.$inferSelect;
export type Order = typeof O.$inferSelect;
type Org = typeof organizations.$inferSelect;

const orderToken = (id: string) => signId("order", id);
export const orderUrl = (id: string, base = appUrl()) => `${base}/order/${orderToken(id)}`;
const itemsText = (lines: Pick<OrderLine, "name" | "quantity">[]) => lines.map((l) => (l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name)).join(", ");

// ---- Coupons ----

async function usableCoupon(tx: Tx, org: Org, raw: string, now = new Date()) {
  const code = cleanCode(raw);
  if (!code) return null;
  const [c] = await tx.select().from(C).where(and(eq(C.organizationId, org.id), eq(C.code, code), eq(C.active, true))).for("update");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: org.timezone }).format(now);
  if (!c || (c.endsOn && c.endsOn < today)) return null;
  if (c.maxUses !== null) {
    const [{ n }] = await tx.select({ n: count() }).from(O).where(and(eq(O.couponId, c.id), or(eq(O.status, "paid"), and(eq(O.status, "pending"), gt(O.expiresAt, now)))));
    if (n >= c.maxUses) return null;
  }
  return c;
}
const BAD_CODE = "That code doesn't work. Check it, or leave it out.";

/** What a code takes off, for the order form to show. */
export async function checkCoupon(shopId: string, raw: string): Promise<Coupon> {
  const [s] = z.uuid().safeParse(shopId).success ? await systemDb().select({ org: outboundShops.organizationId }).from(outboundShops).where(eq(outboundShops.id, shopId)) : [];
  if (!s) throw notFound("Shop");
  const c = await withSystemTenant({ organizationId: s.org, userId: null }, async (tx) => {
    const org = await liveAgency(tx, s.org);
    return org && usableCoupon(tx, org, raw);
  });
  if (!c) throw invalid(BAD_CODE, { coupon: [BAD_CODE] });
  return { code: c.code, percent: c.percent, amountCents: c.amountCents, productId: c.productId };
}

// ---- Placing one ----

const POSTAL = { CA: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, US: /^\d{5}(-\d{4})?$/ };
const place = z
  .object({ line1: z.string().trim().min(3, "Enter the street address").max(120), line2: z.string().trim().max(120).default(""), city: z.string().trim().min(2, "Enter the city").max(80), region: z.string().trim().min(2, "Enter the province or state").max(40), postalCode: z.string().trim().max(12), country: z.enum(["CA", "US"]) })
  .refine((v) => POSTAL[v.country].test(v.postalCode), { path: ["postalCode"], message: "Check the postal code" });
export const buyerEmail = z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a full email address, like name@business.com"));
const orderInput = z.object({
  shopId: z.uuid(),
  items: z.array(z.object({ id: z.uuid(), choice: z.string().regex(/^[a-z0-9]{6,20}$/).optional(), quantity: z.number().int().min(1).max(MAX_EACH) })).min(1, "Pick something first").max(MAX_LINES),
  coupon: z.string().max(60).default(""),
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: buyerEmail,
  phone: z.string().trim().max(40).default(""),
  company: z.string().trim().max(120).default(""),
  shipTo: place.nullish(),
  click: adInput,
  /** Ticked: a clear yes to emails and texts. */
  agreed: z.boolean().default(false),
  /** What they saw as the total. Nobody is charged something else than that. */
  total: z.number().int().min(0),
  /** And as every payment after it, when something is paid monthly or yearly. */
  later: z.number().int().min(0).default(0),
  timezone: z.string().max(60).optional(),
  /** Where Stripe's back button leads: only the shop and landing pages. */
  back: z.string().regex(BACK),
});
export type OrderInput = z.input<typeof orderInput>;

/** `base` is the address they were on, so they come back to the same one from the payment page. */
export async function startOrder(raw: OrderInput, affiliate: string | null = null, now = new Date(), base?: string): Promise<{ url: string }> {
  const parsed = orderInput.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[String(i.path[0] === "shipTo" ? i.path[1] ?? "line1" : i.path[0] ?? "form")] ??= []).push(i.message);
    throw invalid(parsed.error.issues[0]?.message ?? "Check the form and try again.", fieldErrors);
  }
  const v = parsed.data;
  const name = plainName(v.name);
  if (name.length < 2) throw invalid("Enter your name", { name: ["Enter your name"] });
  if (v.phone && !normalizePhone(v.phone)) throw invalid("Enter a 10-digit phone number, or leave it empty", { phone: ["Enter a 10-digit phone number, or leave it empty"] });
  const [shop] = await systemDb().select().from(outboundShops).where(eq(outboundShops.id, v.shopId));
  if (!shop) throw notFound("Shop");
  const provider = paymentProvider();
  const ad = await fromAd(shop.organizationId, v.click, `/shop/${shop.slug}`);
  // Somebody trying again gets back what their last try was holding, and can't pay for both.
  const mine = await systemDb().select().from(O).where(and(eq(O.organizationId, shop.organizationId), eq(O.email, v.email), eq(O.status, "pending"), isNull(O.bookingId), gt(O.expiresAt, now))).limit(10);
  for (const o of mine) await letGo(o, now);

  const { org, order, acct } = await withSystemTenant({ organizationId: shop.organizationId, userId: null }, async (tx) => {
    const org = await liveAgency(tx, shop.organizationId);
    if (!org) throw notFound("Shop");
    // By product and, when it comes in more than one kind, which one. In the order they picked them.
    const want = new Map<string, { id: string; choice?: string; quantity: number }>();
    for (const i of v.items) want.set(itemKey(i), { id: i.id, choice: i.choice, quantity: Math.min(MAX_EACH, (want.get(itemKey(i))?.quantity ?? 0) + i.quantity) });
    const ids = [...new Set([...want.values()].map((w) => w.id))];
    // Locked in the same order every time, so two people after the last one are served one after the other.
    const rows = await tx.select().from(P).where(and(eq(P.organizationId, org.id), eq(P.live, true), inArray(P.id, ids))).orderBy(asc(P.id)).for("update");
    const picks = [...want.values()].map((w) => {
      const p = rows.find((x) => x.id === w.id);
      const kind = p?.choices.find((c) => c.id === w.choice && c.on);
      // One that comes in sizes needs a size, and one that doesn't can't have one.
      if (!p || (p.options.length ? !kind : w.choice)) throw conflict("Something you picked isn't for sale any more. Take another look at your order.");
      return { p, choice: kind?.id, quantity: p.every ? 1 : w.quantity, name: kind ? choiceName(p.name, kind.values) : p.name, unitCents: kind ? kind.priceCents : p.priceCents, stock: kind ? kind.stock : p.stock };
    });
    // One of those at a time, so there's one thing to stop and one card to change.
    if (picks.filter((x) => x.p.every).length > 1) throw conflict("You can only start one monthly or yearly payment at a time. Take one out, and order it after this one.");
    const held = await heldNow(tx, org.id, now);
    for (const x of picks) {
      const left = leftOf(x.stock, held.get(itemKey({ id: x.p.id, choice: x.choice })));
      if (left !== null && left < x.quantity) throw conflict(left ? `There ${left === 1 ? "is" : "are"} only ${left} left of ${x.name}.` : `${x.name} is sold out.`);
    }
    const lines: OrderLine[] = picks.map(({ p, choice, name, unitCents, quantity }) => ({ productId: p.id, ...(choice ? { choice } : {}), name, unitCents, quantity, taxBps: taxOn(org, p), ...(p.every ? { every: p.every as Every, payments: p.payments } : {}) }));
    const ships = rows.some((p) => p.ships);
    if (ships && !v.shipTo) throw invalid("Enter the address to send it to", { line1: ["Enter the address to send it to"] });
    const coupon = v.coupon.trim() ? await usableCoupon(tx, org, v.coupon, now) : null;
    if (v.coupon.trim() && !coupon) throw invalid(BAD_CODE, { coupon: [BAD_CODE] });
    const sum = orderSum(lines, coupon, ships ? shop.shippingCents : 0);
    const later = laterSum(lines);
    if (sum.totalCents !== v.total || (later?.totalCents ?? 0) !== v.later) throw conflict(`The price changed while you were here. The total is now ${formatMoney(sum.totalCents, org.currency)}${later ? ` today, then ${formatMoney(later.totalCents, org.currency)} a ${later.every}` : ""}. Look it over and press the button again.`);
    if (sum.totalCents > 0 && sum.totalCents < MIN_CHARGE) throw precondition("A card payment has to be at least $0.50.");
    if (sum.totalCents > MAX_CHARGE) throw precondition("That's more than one card payment can take. Please get in touch instead.");
    // A free order sends an email right away, so nobody can use it to fill somebody's inbox.
    if (sum.totalCents === 0 && !later && !(await rateLimit(`order:free:${org.id}:${v.email}`, 5, 86400))) throw precondition("You've ordered this a few times today already. Look in your email.");
    const acct = cardAccountFor(org);
    if ((sum.totalCents > 0 || later) && (!acct || !provider.createOrderCheckout)) throw precondition("Card payments aren't switched on yet. Please get in touch instead.");

    const ctx = visitorCtx(tx, org.id);
    const what = itemsText(lines);
    const { prospect, isNew } = await intakeProspect(ctx, {
      name, company: v.company, email: v.email, phone: v.phone, timezone: v.timezone, city: v.shipTo?.city, source: `Order: ${what}`.slice(0, 120), affiliate, ad,
      consent: v.agreed ? "express" : "inquiry", consentNote: v.agreed ? `Ticked "Email and text me" when ordering ${what}` : `Started an order for ${what}`,
    });
    const owner = rows.find((p) => p.createdBy)?.createdBy ?? null;
    if (isNew && owner) await tx.update(outboundProspects).set({ ownerId: owner }).where(eq(outboundProspects.id, prospect.id));
    const [order] = await tx
      .insert(O)
      .values({
        organizationId: org.id, lines, couponId: coupon?.id ?? null, couponCode: coupon?.code ?? null, currency: org.currency, ...sum, name, email: v.email, phone: normalizePhone(v.phone), company: plainName(v.company, 120) || null,
        shipTo: ships && v.shipTo ? { ...v.shipTo, line2: v.shipTo.line2 || undefined, postalCode: v.shipTo.postalCode.toUpperCase() } : null,
        prospectId: prospect.id, providerAccount: acct?.account ?? null, expiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
      })
      .returning();
    return { org, order, acct };
  });
  scheduleEventProcessing();

  if (order.totalCents === 0 && !laterSum(order.lines)) {
    // A code took everything off, so there's nothing to pay.
    await finish(order.id, null, now);
    return { url: `/order/${orderToken(order.id)}` };
  }
  return payPage(order, `Order from ${org.name}`, `${itemsText(order.lines)}${order.shippingCents ? ", shipping" : ""}${order.taxCents ? `, and ${formatMoney(order.taxCents, order.currency)} tax` : ""}`, acct!.account, v.back, base);
}

/** Stripe's page for an order. When it can't be opened there's no order. */
export async function payPage(order: Order, description: string, details: string, account: string | null, back: string, base?: string): Promise<{ url: string }> {
  const later = laterSum(order.lines);
  try {
    const session = await paymentProvider().createOrderCheckout!({
      organizationId: order.organizationId, orderId: order.id, buyerEmail: order.email, amountCents: order.totalCents, currency: order.currency, description: description.slice(0, 200), details: details.slice(0, 480),
      successUrl: orderUrl(order.id, base), cancelUrl: `${orderUrl(order.id, base)}/cancel?to=${encodeURIComponent(back)}`, expiresAt: order.expiresAt, stripeAccount: account,
      repeat: later && { every: later.every, cents: later.totalCents, name: later.payments ? `${later.line.name} (${later.payments} payments)`.slice(0, 200) : later.line.name },
    });
    await systemDb().update(O).set({ checkoutRef: session.ref }).where(eq(O.id, order.id));
    return { url: session.url };
  } catch (e) {
    const db = systemDb() as unknown as Tx;
    if (order.bookingId) await releaseTime(db, order.organizationId, order.bookingId);
    await db.delete(O).where(and(eq(O.id, order.id), eq(O.status, "pending")));
    throw e;
  }
}

/** Stripe closes the payment page when the hold ends. A little longer covers a payment made in the last second. */
const GRACE = 5 * 60_000;

/** Books a meeting that has a price: the time is held while they pay, and theirs once Stripe says they did. */
export async function bookAndPay(slug: string, raw: z.input<typeof publicBookingInput>, seen: number, affiliate: string | null = null, now = new Date(), base?: string): Promise<{ url: string }> {
  const email = String(raw.email ?? "").trim().toLowerCase();
  const expiresAt = new Date(now.getTime() + HOLD_MINUTES * 60_000);
  const [type] = await systemDb().select({ org: outboundBookingTypes.organizationId }).from(outboundBookingTypes).where(eq(outboundBookingTypes.slug, slug));
  if (!type) throw notFound("Booking page");
  // Somebody trying again gets the time from their last try back, and can't pay for both.
  for (const o of await systemDb().select().from(O).where(and(eq(O.organizationId, type.org), eq(O.email, email), eq(O.status, "pending"), isNotNull(O.bookingId), gt(O.expiresAt, now))).limit(10)) await letGo(o, now);
  const r = await holdTime(slug, raw, affiliate, new Date(expiresAt.getTime() + GRACE), async ({ tx, org, t, b, p, phone }) => {
    const price = priceOf(t, org);
    if (!price || price.sum.totalCents !== seen) throw conflict(price ? `The price changed while you were here. It's now ${formatMoney(price.sum.totalCents, org.currency)}. Look it over and press the button again.` : "This one is free now. Press the button again.");
    const acct = cardAccountFor(org);
    if (!acct || !paymentProvider().createOrderCheckout) throw precondition("Card payments aren't switched on yet. Please get in touch instead.");
    const [order] = await tx
      .insert(O)
      .values({
        organizationId: org.id, lines: [{ ...price.line, meeting: { at: b.startsAt.toISOString(), terms: t.terms } }], currency: org.currency, ...price.sum, name: plainName(raw.name), email, phone, company: plainName(raw.company ?? "", 120) || null,
        prospectId: p.id, bookingId: b.id, providerAccount: acct.account, expiresAt,
      })
      .returning();
    return { org, order, account: acct.account, when: formatInTz(b.startsAt, b.guestTimezone ?? org.timezone, "EEEE, MMMM d 'at' h:mm a") };
  });
  return payPage(r.order, `${itemsText(r.order.lines)} with ${r.org.name}`, `${r.when}${r.order.taxCents ? `, including ${formatMoney(r.order.taxCents, r.order.currency)} tax` : ""}`, r.account, `/b/${slug}`, base);
}

/** Closes the payment page of an order nobody paid yet, so what it was holding is for sale again. False when it can't be closed, like when it was just paid. */
export async function letGo(o: Order, now = new Date()): Promise<boolean> {
  const provider = paymentProvider();
  if (o.status !== "pending" || !o.checkoutRef || !provider.cancelOrderCheckout) return false;
  try {
    await provider.cancelOrderCheckout(o.checkoutRef, o.providerAccount);
  } catch {
    return false;
  }
  await systemDb().update(O).set({ expiresAt: now }).where(and(eq(O.id, o.id), eq(O.status, "pending"), gt(O.expiresAt, now)));
  if (o.bookingId) await releaseTime(systemDb() as unknown as Tx, o.organizationId, o.bookingId);
  return true;
}

/** The meetings these were for are off, so nobody should still be able to pay. */
export async function closePayPages(organizationId: string, bookingIds: string[]) {
  for (const o of await systemDb().select().from(O).where(and(eq(O.organizationId, organizationId), inArray(O.bookingId, bookingIds), eq(O.status, "pending")))) await letGo(o);
}

/** They pressed "back" on the payment page. */
export async function leaveOrder(token: string): Promise<boolean> {
  const id = readSignedId("order", token);
  const [o] = id ? await systemDb().select().from(O).where(eq(O.id, id)) : [];
  return o ? letGo(o) : false;
}

// ---- Paid ----

type Paid = { orderId: string; /** The subscription it started, which is read from Stripe before anything is believed. */ subscriptionRef?: string | null; account: string | null; paymentRef: string; checkoutRef: string | null; amountCents: number; currency?: string | null; at: Date };

/** Stripe says an order was paid. Safe to call again for the same payment: only the first call does anything. */
export async function completeOrder(ev: Paid): Promise<string | null> {
  if (!z.uuid().safeParse(ev.orderId).success) return null;
  const [o] = await systemDb().select().from(O).where(eq(O.id, ev.orderId));
  // Only the Stripe account this order was started on may confirm it.
  if (!o || (o.providerAccount ?? null) !== ev.account) return null;
  if (o.status === "paid" || !ev.subscriptionRef) await finish(o.id, ev, ev.at);
  else {
    const sub = await paymentProvider().readSubscription?.(ev.subscriptionRef, ev.account);
    // Stripe asks again later, so nothing is lost when it can't be read right now.
    if (!sub) throw new Error("The subscription behind this order can't be read yet");
    if (sub.orderId !== o.id) return null;
    const first = sub.paid[0];
    if (!first && ev.amountCents > 0) throw new Error("The first bill of this subscription can't be read yet");
    await finish(o.id, { ...ev, amountCents: first?.amountCents ?? 0, paymentRef: first?.paymentRef ?? ev.paymentRef }, ev.at, sub);
  }
  return o.organizationId;
}

async function finish(orderId: string, ev: Paid | null, at: Date, sub: SubscriptionState | null = null) {
  const [found] = await systemDb().select({ org: O.organizationId }).from(O).where(eq(O.id, orderId));
  const done = await withSystemTenant({ organizationId: found.org, userId: null }, async (tx) => {
    const [o] = await tx.select().from(O).where(and(eq(O.id, orderId), eq(O.organizationId, found.org))).for("update");
    if (!o || o.status === "paid") return null;
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, found.org));
    const later = laterSum(o.lines);
    if (ev) {
      const wrong = o.checkoutRef && ev.checkoutRef && o.checkoutRef !== ev.checkoutRef ? "a different checkout" : ev.currency && ev.currency.toLowerCase() !== o.currency.toLowerCase() ? "a different currency" : ev.amountCents < o.totalCents ? "less than the price" : later && !sub ? "one time only, not every " + later.every : null;
      if (wrong) {
        const problem = `Stripe reported a payment for ${wrong} (${formatMoney(ev.amountCents, ev.currency?.toUpperCase() || o.currency)}). Look it up in Stripe before you hand anything over.${sub ? ` Stripe will charge them again every ${later?.every ?? "time"} until you cancel it there.` : ""}`;
        await tx.update(O).set({ problem }).where(eq(O.id, o.id));
        return { org, o: { ...o, problem }, mismatch: true as const };
      }
    } else if (o.totalCents !== 0 || later) return null;

    const visitor = visitorCtx(tx, org.id);
    const ctx: CommandContext = { tx, actor: systemActor(org), emit: visitor.emit };
    const number = await nextNumber(tx, org.id, "order");
    const what = itemsText(o.lines);
    const asked = o.requestId ? await settleRequest(tx, o, at) : null;
    const invoice = ev && o.totalCents > 0 ? await bill(ctx, o, number, ev) : null;

    // What's left of each, and what the buyer is due.
    const ids = [...new Set(o.lines.map((l) => l.productId))];
    const products = await tx.select().from(P).where(and(eq(P.organizationId, org.id), inArray(P.id, ids))).orderBy(asc(P.id)).for("update");
    const short: string[] = [];
    for (const l of o.lines) {
      const p = products.find((x) => x.id === l.productId);
      const kind = l.choice ? p?.choices.find((c) => c.id === l.choice) : undefined;
      // A size that was taken away since has no stock to keep.
      const had = l.choice ? kind?.stock ?? null : p?.stock ?? null;
      if (!p || had === null) continue;
      if (had < l.quantity) short.push(l.name);
      const stock = Math.max(0, had - l.quantity);
      // Kept up to date here too, because the next line can be another size of the same product.
      if (kind) p.choices = p.choices.map((c) => (c.id === kind.id ? { ...c, stock } : c));
      else p.stock = stock;
      await tx.update(P).set(kind ? { choices: p.choices } : { stock }).where(eq(P.id, p.id));
    }

    let [who] = o.prospectId ? await tx.select().from(outboundProspects).where(and(eq(outboundProspects.id, o.prospectId), eq(outboundProspects.organizationId, org.id))).for("update") : [];
    who ??= (await intakeProspect(visitor, { name: o.name, company: o.company, email: o.email, phone: o.phone, source: `Order: ${what}`.slice(0, 120), consentNote: `Ordered ${what}` })).prospect;
    // Somebody who paid may be written to for two years. A clear yes already on file is stronger, so it stays.
    if (ev && who.consentBasis !== "express") await tx.update(outboundProspects).set({ consentBasis: "customer", consentNote: `Bought ${what} (order ${number})`.slice(0, 500), consentAt: at }).where(eq(outboundProspects.id, who.id));
    const tags = [...new Set(products.flatMap((p) => (p.tag ? [p.tag] : [])))];
    if (tags.length) await changeTags(visitor, who, tags).catch(() => null);

    const places: Order["places"] = [];
    const mail: { c: typeof courses.$inferSelect; m: typeof courseMembers.$inferSelect }[] = [];
    for (const courseId of new Set(products.flatMap((p) => (p.courseId ? [p.courseId] : [])))) {
      const [c] = await tx.select().from(courses).where(and(eq(courses.id, courseId), eq(courses.organizationId, org.id)));
      if (!c) continue;
      const { member, isNew } = await enroll(tx, c, { name: o.name, email: o.email, prospectId: who.id, source: "order" });
      places.push({ courseId, memberId: member.id, isNew });
      // A place this address already had is only ever sent to the address. Whoever typed it may be somebody else.
      if (!isNew) mail.push({ c, m: member });
    }

    // Last, because a booking page is always locked after the person.
    const meeting = o.lines.find((l) => l.meeting)?.meeting;
    const booked = meeting && o.bookingId ? await confirmTime(visitor, org, o.bookingId, who, { name: o.name, email: o.email, phone: o.phone }) : null;
    const problem = meeting && !booked ? `They paid for ${formatInTz(new Date(meeting.at), org.timezone, "EEEE, MMMM d 'at' h:mm a")}, but that time was given to somebody else before the payment came through. Book them another time, or refund them.` : short.length ? `Sold more than you had of ${short.join(", ")}.` : null;
    const plan = sub && later ? await startSubscription(tx, o, who.id, sub, later) : null;
    const [paid] = await tx.update(O).set({ status: "paid", number, paidAt: at, invoiceId: invoice?.id ?? null, prospectId: who.id, places, problem: [problem, plan?.twice, asked].filter(Boolean).join(" ") || null, subscriptionId: plan?.row.id ?? null, billRef: sub?.paid[0]?.ref ?? null }).where(eq(O.id, o.id)).returning();
    await recordActivity(tx, visitor.actor, who.id, { kind: "order", title: `${meeting || o.requestId ? "Paid for" : "Bought"} ${what}`.slice(0, 200), detail: `${formatMoney(o.totalCents, o.currency)}, order ${number}`, link: `/outbound/shop/orders/${o.id}` });
    await visitor.emit({ type: "outbound.order_paid", entityType: "outbound_prospect", entityId: who.id, payload: { prospectId: who.id, orderId: o.id, productIds: meeting || o.requestId ? [] : ids, totalCents: o.totalCents } });
    return { org, o: paid, mismatch: false as const, who, mail, invoice, products, booked, plan: plan?.row ?? null };
  });
  scheduleEventProcessing();
  if (!done) return;
  // The order is safe. Nothing after this may undo it.
  // Paid in the last second, while they had already started again: that second page closes, so it can't be paid too.
  if (done.o.requestId && !done.mismatch)
    for (const x of await systemDb().select().from(O).where(and(eq(O.organizationId, done.org.id), eq(O.requestId, done.o.requestId), eq(O.status, "pending"), ne(O.id, done.o.id), gt(O.expiresAt, new Date())))) await letGo(x).catch((e) => console.error("second payment page", e));
  const tell = (title: string, body: string) => {
    const n = { type: "outbound.order", title, body, link: `/outbound/shop/orders/${done.o.id}` };
    const owner = done.mismatch ? null : done.who.ownerId ?? done.products.find((p) => p.createdBy)?.createdBy;
    return notifyAboutProspect(done.org.id, done.mismatch ? done.o.prospectId : done.who.id, owner, "leads.edit", n).catch((e) => console.error("order alert", e));
  };
  if (done.mismatch) return void (await tell("A payment doesn't match its order", done.o.problem!));
  const unsent = await sendOrderEmail(done.org, done.o, done.invoice?.token ?? null, done.plan).catch((e) => (console.error("order email", e), "It didn't go out."));
  if (unsent) {
    // The buyer was promised one, so a person has to know.
    done.o.problem = [done.o.problem, NO_RECEIPT].filter(Boolean).join(" ");
    await systemDb().update(O).set({ problem: done.o.problem }).where(eq(O.id, done.o.id));
  }
  if (done.booked) await announcePaid(done.booked.b, done.booked.ids, done.who.contactName ?? done.who.company, `${formatMoney(done.o.totalCents, done.o.currency)}, order ${done.o.number}`, done.org.timezone);
  for (const { c, m } of done.mail) if (c.live) await sendCourseLink(done.org, c, m).catch((e) => console.error("course link", e));
  // Whoever takes the meeting just heard about it.
  if (done.booked && !done.o.problem) return;
  const name = done.who.contactName ?? done.who.company;
  const sum = formatMoney(done.o.totalCents, done.o.currency);
  await tell(done.o.requestId ? `${name} paid ${sum}` : `${sum} order from ${name}`, [`${itemsText(done.o.lines)}.`, done.o.shipTo ? "It needs to be sent." : null, done.o.problem].filter(Boolean).join(" "));
}

/** The request this pays is settled. What somebody should know when it was paid twice, or paid after it was canceled. */
async function settleRequest(tx: Tx, o: Order, at: Date): Promise<string | null> {
  const [r] = await tx.select({ id: A.id, status: A.status }).from(A).where(and(eq(A.id, o.requestId!), eq(A.organizationId, o.organizationId))).for("update");
  if (!r) return null;
  if (r.status === "paid") {
    const [first] = await tx.select({ number: O.number }).from(O).where(and(eq(O.requestId, r.id), eq(O.organizationId, o.organizationId), eq(O.status, "paid"))).orderBy(asc(O.paidAt)).limit(1);
    return `This was already paid${first?.number ? ` with order ${first.number}` : ""}, so they paid twice. Refund one of the two.`;
  }
  await tx.update(A).set({ status: "paid", closedAt: at }).where(eq(A.id, r.id));
  return r.status === "canceled" ? "You canceled this request while they were paying it. Refund them if they shouldn't have paid." : null;
}

/** Written down with the order that started it. From here on Stripe charges the card, and subscriptions.ts keeps up with it. */
async function startSubscription(tx: Tx, o: Order, prospectId: string, sub: SubscriptionState, later: NonNullable<ReturnType<typeof laterSum>>) {
  const [same] = await tx.select({ at: S.createdAt }).from(S).innerJoin(O, eq(O.id, S.orderId)).where(and(eq(S.organizationId, o.organizationId), ne(S.status, "ended"), eq(S.stopping, false), eq(O.email, o.email), sql`${S.line}->>'productId' = ${later.line.productId}`)).limit(1);
  const [row] = await tx
    .insert(S)
    .values({
      organizationId: o.organizationId, orderId: o.id, prospectId, line: later.line, every: later.every, payments: later.payments, currency: o.currency, itemsCents: later.itemsCents, totalCents: later.totalCents,
      status: sub.status, paidCount: Math.max(1, sub.paid.length), paidUntil: sub.periodEnd, stopping: sub.stopping, endedAt: sub.endedAt, providerRef: sub.ref, providerCustomerRef: sub.customerRef, providerAccount: o.providerAccount,
    })
    .returning();
  return { row, twice: same ? `This email address was already paying for ${later.line.name}. Make sure they meant to get it twice.` : null };
}

/** The invoice behind a paid order, so tax, refunds and the books work the way they do for everything else. */
export async function bill(ctx: CommandContext, o: Order, number: number, ev: Pick<Paid, "at" | "paymentRef" | "checkoutRef">) {
  const org = ctx.actor.organizationId;
  const [same] = (await findDuplicatesTx(ctx.tx, org, { email: o.email })).filter((d) => d.kind === "customer");
  const [first, ...rest] = o.name.split(/\s+/);
  // Emails and texts to customers have their own rules, so buying something doesn't switch those on.
  const customer = same ?? (await createCustomerInTx(ctx, { type: o.company ? "commercial" : "residential", companyName: o.company, firstName: first.slice(0, 80), lastName: rest.join(" ").slice(0, 80) || null, email: o.email, phone: o.phone, smsOptIn: false, emailOptIn: false }));
  const inv = await createInvoice.inTx(ctx, {
    customerId: customer.id,
    items: withShipping(o.lines, o.shippingCents).map((l) => ({ serviceId: null, name: l.name, quantity: l.quantity, unitPriceCents: l.unitCents, taxRateBps: l.taxBps })),
    discount: o.discountCents ? { type: "amount", value: o.discountCents / 100 } : undefined,
    notes: `Order ${number}, paid online.${o.couponCode ? ` Code ${o.couponCode}.` : ""}`,
    dueDate: new Intl.DateTimeFormat("en-CA", { timeZone: ctx.actor.timezone }).format(ev.at),
  });
  await issueInTx(ctx, inv.id);
  await recordPaidCheckout(ctx.tx, org, { invoiceId: inv.id, amountCents: o.totalCents, paymentRef: ev.paymentRef, checkoutRef: ev.checkoutRef ?? o.checkoutRef, account: o.providerAccount, at: ev.at });
  const [row] = await ctx.tx.select({ token: invoices.publicToken }).from(invoices).where(eq(invoices.id, inv.id));
  return { id: inv.id, token: row.token };
}

/** The buyer's receipt. The invoice link is only ever sent to the address, because an invoice can show details already on file. */
export const NO_RECEIPT = "Their receipt didn't go out by email. Check your email settings, then send it again from here.";

export async function sendOrderEmail(org: Org, o: Order, invoiceToken: string | null, plan: Subscription | null): Promise<string | null> {
  const money = (n: number) => formatMoney(n, o.currency);
  const row = (label: string, value: string, bold = false) => `<tr><td style="padding:6px 0;${bold ? "font-weight:700;border-top:1px solid #e5e7eb;" : ""}">${escapeHtml(label)}</td><td style="padding:6px 0;text-align:right;white-space:nowrap;${bold ? "font-weight:700;border-top:1px solid #e5e7eb;" : ""}">${escapeHtml(value)}</td></tr>`;
  const lines: [string, string][] = [
    ...o.lines.map((l): [string, string] => [l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name, money(l.unitCents * l.quantity)]),
    ...(o.discountCents ? [[`Code ${o.couponCode ?? ""}`.trim(), `-${money(o.discountCents)}`] as [string, string]] : []),
    ...(o.shippingCents ? [["Shipping", money(o.shippingCents)] as [string, string]] : []),
    ...(o.taxCents ? [["Tax", money(o.taxCents)] as [string, string]] : []),
  ];
  const first = firstNameOf(o.name);
  const hi = /[:/@<>{}]|\w\.\w{2}/.test(first) ? "Hi there" : `Hi ${first}`;
  const invoice = invoiceToken ? invoicePublicUrl(invoiceToken) : null;
  const m = await meetingOf(systemDb() as unknown as Tx, o);
  const next = plan && planWords(plan, org.timezone);
  const say = plan && o.renewal
    ? { subject: `Your payment to ${org.name}`, thanks: `we got your payment for ${plan.line.name}.`, more: next!, button: "See your plan", url: orderUrl(plan.orderId), keep: KEEP_PLAN }
    : plan
    ? { subject: `Your order from ${org.name}`, thanks: "thanks for your order.", more: `Everything that comes with it is on your order page. ${next}`, button: "Open your order", url: orderUrl(o.id), keep: KEEP_PLAN }
    : o.requestId
    ? { subject: `Your receipt from ${org.name}`, thanks: "thanks, we got your payment.", more: "This email is your receipt.", button: "Open your receipt", url: orderUrl(o.id), keep: "Anyone with the link can open your receipt." }
    : !m
    ? { subject: `Your order from ${org.name}`, thanks: "thanks for your order.", more: "Everything that comes with it is on your order page.", button: "Open your order", url: orderUrl(o.id), keep: "Keep this email. Anyone with the link can open your order." }
    : m.url
      ? { subject: `Your receipt from ${org.name}`, thanks: "thanks, that's paid.", more: "The details of your meeting are in a separate email.", button: "See your meeting", url: m.url, keep: "Keep this email. Anyone with the link can move or cancel your meeting." }
      : { subject: `Your receipt from ${org.name}`, thanks: "we got your payment.", more: `The time you picked was taken before it came through, so you don't have a time yet. ${org.name} knows. Reply to this email to pick another one or get your money back.`, button: "Open your order", url: orderUrl(o.id), keep: "Keep this email. Anyone with the link can open your order." };
  const r = await sendEmail({
    organizationId: org.id,
    to: o.email,
    subject: say.subject,
    category: "order.receipt",
    entityType: "outbound_order",
    entityId: o.id,
    replyTo: org.email ?? undefined,
    html: emailLayout({
      businessName: org.name,
      heading: `Order ${o.number}`,
      bodyHtml: `<p>${escapeHtml(`${hi}, ${say.thanks} ${say.more}`)}</p><table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:16px 0">${lines.map(([a, b]) => row(a, b)).join("")}${row(o.totalCents ? "Total paid" : "Total", money(o.totalCents), true)}</table>${invoice ? `<p><a href="${escapeHtml(invoice)}">See the invoice</a></p>` : ""}`,
      action: { label: say.button, url: say.url },
      footer: say.keep,
    }),
    text: [`${hi}, ${say.thanks} ${say.more}`, "", ...lines.map(([a, b]) => `${a}: ${b}`), `${o.totalCents ? "Total paid" : "Total"}: ${money(o.totalCents)}`, "", `${say.button}: ${say.url}`, ...(invoice ? [`Invoice: ${invoice}`] : [])].join("\n"),
  });
  return r.status === "sent" ? null : r.error ?? "It didn't go out.";
}

const KEEP_PLAN = "Keep this email. Your order page is where you change your card or stop, and anyone with the link can open it.";
/** What happens next with something that's paid every month or year, in words for the buyer. */
export function planWords(s: Subscription, timezone: string): string {
  const day = s.paidUntil && formatInTz(s.paidUntil, timezone, "MMMM d, yyyy");
  const each = formatMoney(s.totalCents, s.currency);
  if (s.payments && s.paidCount >= s.payments) return `That was the last of ${s.payments} payments, so it's paid off.`;
  if (s.status === "ended" || s.stopping || !day) return "There are no more payments after this.";
  if (s.status === "late") return `The last payment of ${each} didn't go through. You can change your card on your order page.`;
  if (s.payments) return `That's ${s.paidCount} of ${s.payments} payments. The next ${each} is charged to your card on ${day}.`;
  return `The next ${each} is charged to your card on ${day}, and every ${s.every} after that until you stop. You can stop any time on your order page.`;
}

// ---- Not paid ----

/** People who started to pay and didn't finish. What they picked is for sale again, and a workflow can follow up. */
export async function sweepOrders(now = new Date()): Promise<number> {
  const late = await systemDb().select({ id: O.id, org: O.organizationId }).from(O).where(and(eq(O.status, "pending"), lt(O.expiresAt, new Date(now.getTime() - GRACE)))).orderBy(asc(O.expiresAt)).limit(200);
  let n = 0;
  for (const x of late)
    await withSystemTenant({ organizationId: x.org, userId: null }, async (tx) => {
      const [o] = await tx.update(O).set({ status: "left" }).where(and(eq(O.id, x.id), eq(O.status, "pending"))).returning();
      if (!o) return;
      n++;
      if (o.bookingId) await releaseTime(tx, x.org, o.bookingId);
      // Stripe did report something for this one, so nobody is told they didn't pay.
      if (!o.prospectId || o.problem) return;
      // They tried again, so the later order speaks for them.
      if ((await tx.select({ id: O.id }).from(O).where(and(eq(O.prospectId, o.prospectId), eq(O.organizationId, x.org), ne(O.id, o.id), gt(O.createdAt, o.createdAt))).limit(1)).length) return;
      // Nobody waits for this payment any more, so nobody follows up on it either.
      if (o.requestId && !(await tx.select({ id: A.id }).from(A).where(and(eq(A.id, o.requestId), eq(A.organizationId, x.org), eq(A.status, "open")))).length) return;
      const ctx = visitorCtx(tx, x.org);
      await recordActivity(tx, ctx.actor, o.prospectId, { kind: "order", title: `Started to pay for ${itemsText(o.lines)}, didn't finish`.slice(0, 200), detail: formatMoney(o.totalCents, o.currency), link: `/outbound/shop/orders/${o.id}` });
      await ctx.emit({ type: "outbound.order_left", entityType: "outbound_prospect", entityId: o.prospectId, payload: { prospectId: o.prospectId, orderId: o.id, productIds: o.requestId ? [] : productsIn(o.lines) } });
    }).catch((e) => console.error("order sweep", e));
  if (n) scheduleEventProcessing();
  return n;
}

// ---- The buyer's page ----

export async function publicOrder(token: string) {
  const id = readSignedId("order", token);
  if (!id) return null;
  const db = systemDb() as unknown as Tx;
  const [o] = await db.select().from(O).where(eq(O.id, id));
  const org = o ? await liveAgency(db, o.organizationId) : null;
  if (!o || !org) return null;
  const [shop] = await db.select().from(outboundShops).where(eq(outboundShops.organizationId, org.id));
  const [inv] = o.invoiceId ? await db.select({ refunded: invoices.amountRefundedCents }).from(invoices).where(eq(invoices.id, o.invoiceId)) : [];
  const [asked] = o.requestId ? await db.select({ status: A.status }).from(A).where(and(eq(A.id, o.requestId), eq(A.organizationId, org.id))) : [];
  const refunded = !!inv && o.totalCents > 0 && inv.refunded >= o.totalCents;
  const base = {
    org: { ...shopFace(org), email: org.email }, style: shop?.style ?? DEFAULT_STYLE, shopId: shop?.id ?? "", slug: shop?.slug ?? "", shop: shop?.live ? shop.slug : null,
    // A payment that didn't match is looked at by a person, so the buyer isn't told that nothing was charged.
    state: (refunded ? "refunded" : o.status !== "paid" && o.problem ? "pending" : o.status) as "pending" | "paid" | "left" | "refunded",
    number: o.number, lines: o.lines, itemsCents: o.itemsCents, discountCents: o.discountCents, couponCode: o.couponCode, shippingCents: o.shippingCents, taxCents: o.taxCents, totalCents: o.totalCents, currency: o.currency,
    // Only the town: this link can be passed on.
    ship: o.shipTo ? { city: o.shipTo.city, sentAt: o.shippedAt } : null,
    receipt: true,
    due: [] as Due[],
    meeting: await meetingOf(db, o),
    /** Somebody asked them for this payment. The way back to it while it's still waiting. */
    asked: o.requestId ? { again: asked?.status === "open" ? payPath(o.requestId) : null } : null,
    plan: await planOf(db, o),
  };
  // What they stopped paying for isn't handed out any more.
  if (base.state !== "paid" || (base.plan?.state === "ended")) return base;
  // Never promise an email that didn't go out.
  const [mail] = await db.select({ status: outboundEmails.status }).from(outboundEmails).where(and(eq(outboundEmails.organizationId, org.id), eq(outboundEmails.entityType, "outbound_order"), eq(outboundEmails.entityId, o.id))).orderBy(desc(outboundEmails.createdAt)).limit(1);
  base.receipt = !mail || !["not_sent", "failed", "bounced"].includes(mail.status);
  const products = await db.select().from(P).where(and(eq(P.organizationId, org.id), inArray(P.id, o.lines.map((l) => l.productId))));
  // Once per product, however many sizes of it they took.
  for (const id of new Set(o.lines.map((l) => l.productId))) {
    const p = products.find((x) => x.id === id);
    if (p) base.due.push(await whatsDue(db, org, o, p));
  }
  base.due = base.due.filter((d) => d.thanks || d.link || d.course || d.booking);
  return base;
}
/** The meeting an order pays for: where to see it once it's booked, and where to pick a time again. */
async function meetingOf(db: Tx, o: Order): Promise<{ at: string; url: string | null; again: string | null } | null> {
  const m = o.lines.find((l) => l.meeting)?.meeting;
  if (!m) return null;
  const [b] = o.bookingId ? await db.select({ id: outboundBookings.id, status: outboundBookings.status, slug: outboundBookingTypes.slug, active: outboundBookingTypes.active }).from(outboundBookings).leftJoin(outboundBookingTypes, eq(outboundBookingTypes.id, outboundBookings.typeId)).where(and(eq(outboundBookings.id, o.bookingId), eq(outboundBookings.organizationId, o.organizationId))) : [];
  return { at: m.at, url: b && !["held", "lapsed"].includes(b.status) ? manageUrl(b.id) : null, again: b?.active ? `/b/${b.slug}` : null };
}
/** What the buyer pays every month or year, as Stripe last said. */
async function planOf(db: Tx, o: Order) {
  if (!o.subscriptionId) return null;
  const [s] = await db.select().from(S).where(and(eq(S.id, o.subscriptionId), eq(S.organizationId, o.organizationId)));
  if (!s) return null;
  const paidOff = s.payments !== null && s.paidCount >= s.payments;
  return { name: s.line.name, every: s.every as Every, payments: s.payments, paidCount: s.paidCount, totalCents: s.totalCents, paidUntil: s.paidUntil, endedAt: s.endedAt, state: (paidOff ? "paid_off" : s.status === "ended" ? "ended" : s.status === "late" ? "late" : s.stopping ? "stopping" : "active") as PlanState };
}
export type PlanState = "active" | "late" | "stopping" | "ended" | "paid_off";
export type OrderPage = NonNullable<Awaited<ReturnType<typeof publicOrder>>>;
export type Due = { name: string; thanks: string | null; link: { url: string; label: string } | null; /** No link here: it was emailed, because this address already had a place, or the course isn't open yet. */ course: { title: string; url: string | null; open: boolean } | null; booking: { url: string; name: string } | null };

async function whatsDue(db: Tx, org: Org, o: Order, p: Product): Promise<Due> {
  const due: Due = { name: p.name, thanks: p.thanks, link: p.link ? { url: p.link, label: p.linkLabel ?? "Open it" } : null, course: null, booking: null };
  const place = p.courseId ? o.places.find((x) => x.courseId === p.courseId) : null;
  if (place) {
    const [f] = await db.select({ c: courses, m: courseMembers }).from(courseMembers).innerJoin(courses, eq(courses.id, courseMembers.courseId)).where(and(eq(courseMembers.id, place.memberId), eq(courseMembers.organizationId, org.id)));
    if (f) due.course = { title: f.c.title, url: place.isNew && f.c.live ? learnUrl(f.m) : null, open: f.c.live };
  }
  if (p.bookingId) {
    const [t] = await db.select({ slug: outboundBookingTypes.slug, name: outboundBookingTypes.name }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, p.bookingId), eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true), eq(outboundBookingTypes.priceCents, 0)));
    if (t) due.booking = { url: `/b/${t.slug}`, name: t.name };
  }
  return due;
}

// ---- The agency's side ----

const PER_PAGE = 50;
export const listOrders = (actor: Actor, f: { q?: string; state?: string; page?: number } = {}) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const q = f.q?.trim().slice(0, 80).replace(/[\\%_]/g, "\\$&");
    const state = f.state === "left" ? eq(O.status, "left") : f.state === "send" ? and(eq(O.status, "paid"), sql`${O.shipTo} is not null and ${O.shippedAt} is null`) : f.state === "all" ? undefined : eq(O.status, "paid");
    const where = and(eq(O.organizationId, org), state, q ? or(ilike(O.name, `%${q}%`), ilike(O.email, `%${q}%`), /^\d{1,9}$/.test(q) ? eq(O.number, Number(q)) : undefined) : undefined);
    const [{ n }] = await tx.select({ n: count() }).from(O).where(where);
    const pages = Math.max(1, Math.ceil(n / PER_PAGE));
    const page = Math.min(pages, Math.max(1, Math.trunc(f.page || 1)));
    const rows = await tx
      .select({ id: O.id, number: O.number, status: O.status, lines: O.lines, name: O.name, totalCents: O.totalCents, currency: O.currency, createdAt: O.createdAt, paidAt: O.paidAt, renewal: O.renewal, needsSending: sql<boolean>`${O.shipTo} is not null and ${O.shippedAt} is null`, problem: O.problem, refundedCents: sql<number>`coalesce(${invoices.amountRefundedCents}, 0)::bigint`.mapWith(Number) })
      .from(O)
      .leftJoin(invoices, eq(invoices.id, O.invoiceId))
      .where(where)
      .orderBy(desc(sql`coalesce(${O.paidAt}, ${O.createdAt})`))
      .limit(PER_PAGE)
      .offset((page - 1) * PER_PAGE);
    const [s] = await tx
      .select({
        soldCents: sql<number>`coalesce(sum(${O.totalCents} - ${O.taxCents} - coalesce(${invoices.amountRefundedCents}, 0)) filter (where ${O.status} = 'paid' and ${O.paidAt} > now() - interval '30 days'), 0)::bigint`.mapWith(Number),
        paid: sql<number>`count(*) filter (where ${O.status} = 'paid' and ${O.paidAt} > now() - interval '30 days')::int`,
        left: sql<number>`count(*) filter (where ${O.status} = 'left' and ${O.createdAt} > now() - interval '30 days')::int`,
        any: sql<boolean>`count(*) > 0`,
        toSend: sql<number>`count(*) filter (where ${O.status} = 'paid' and ${O.shipTo} is not null and ${O.shippedAt} is null)::int`,
      })
      .from(O)
      .leftJoin(invoices, eq(invoices.id, O.invoiceId))
      .where(eq(O.organizationId, org));
    return { rows, page, perPage: PER_PAGE, total: n, stats: s };
  });

export const orderDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [r] = await tx
      .select({ order: O, invoice: { id: invoices.id, number: invoices.number, refundedCents: invoices.amountRefundedCents }, prospect: { id: outboundProspects.id, name: outboundProspects.contactName, company: outboundProspects.company } })
      .from(O)
      .leftJoin(invoices, eq(invoices.id, O.invoiceId))
      .leftJoin(outboundProspects, eq(outboundProspects.id, O.prospectId))
      .where(and(eq(O.id, id), eq(O.organizationId, actor.organizationId)));
    if (!r) throw notFound("Order");
    const [b] = r.order.bookingId ? await tx.select({ startsAt: outboundBookings.startsAt, status: outboundBookings.status }).from(outboundBookings).where(and(eq(outboundBookings.id, r.order.bookingId), eq(outboundBookings.organizationId, actor.organizationId))) : [];
    const [sub] = r.order.subscriptionId ? await tx.select().from(S).where(and(eq(S.id, r.order.subscriptionId), eq(S.organizationId, actor.organizationId))) : [];
    // A later payment has no page of its own: the buyer sees everything on the first order's.
    return { ...r, meeting: b ?? null, subscription: sub ?? null, url: r.order.status === "paid" ? orderUrl(r.order.renewal && sub ? sub.orderId : r.order.id) : null };
  });

/** The products on an order. A meeting has a line too, but it isn't one. */
const productsIn = (lines: Order["lines"]) => [...new Set(lines.filter((l) => !l.meeting).map((l) => l.productId))];

async function ownOrder(tx: Tx, actor: Pick<Actor, "organizationId">, id: string): Promise<Order> {
  await assertAgency(tx, actor);
  const [o] = await tx.select().from(O).where(and(eq(O.id, id), eq(O.organizationId, actor.organizationId))).for("update");
  if (!o) throw notFound("Order");
  return o;
}

export const setOrderSent = defineCommand({
  name: "outbound.setOrderSent",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), sent: z.boolean() }),
  run: async ({ tx, actor, emit }, { id, sent }) => {
    const o = await ownOrder(tx, actor, id);
    if (o.status !== "paid" || !o.shipTo) throw precondition("There's nothing to send for this order.");
    await tx.update(O).set({ shippedAt: sent ? o.shippedAt ?? new Date() : null }).where(eq(O.id, id));
    if (sent && !o.shippedAt && o.prospectId) await emit({ type: "outbound.order_sent", entityType: "outbound_prospect", entityId: o.prospectId, payload: { prospectId: o.prospectId, orderId: o.id, productIds: productsIn(o.lines) } });
  },
});

export const clearOrderProblem = defineCommand({
  name: "outbound.clearOrderProblem",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await ownOrder(tx, actor, id);
    await tx.update(O).set({ problem: null }).where(eq(O.id, id));
  },
});

/** Money went back on what they paid: an order, a payment you asked for, or a signed proposal. Says whose it was. */
export async function moneyBack(organizationId: string, paymentId: string, amountCents: number): Promise<boolean> {
  return withSystemTenant({ organizationId, userId: null }, async (tx) => {
    if (!(await liveAgency(tx, organizationId))) return false;
    const [x] = await tx.execute<{ prospect_id: string; invoice_id: string }>(sql`
      select coalesce(o.prospect_id, r.prospect_id) as prospect_id, i.id as invoice_id from payments y
      join invoices i on i.id = y.invoice_id and i.organization_id = y.organization_id
      left join outbound_orders o on o.invoice_id = i.id and o.organization_id = i.organization_id
      left join outbound_proposals r on r.invoice_id = i.id and r.organization_id = i.organization_id
      where y.id = ${paymentId} and y.organization_id = ${organizationId} and coalesce(o.prospect_id, r.prospect_id) is not null limit 1`);
    if (!x) return false;
    await visitorCtx(tx, organizationId).emit({ type: "outbound.refunded", entityType: "outbound_prospect", entityId: x.prospect_id, payload: { prospectId: x.prospect_id, invoiceId: x.invoice_id, amountCents } });
    return true;
  });
}

/** Sends the receipt again, to the address on the order. */
export async function resendOrder(actor: Actor, id: string) {
  const f = await agencyQuery(actor, "leads.edit", async (tx) => {
    const o = await ownOrder(tx, actor, z.uuid().parse(id));
    if (o.status !== "paid") throw precondition("It isn't paid yet.");
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const [inv] = o.invoiceId ? await tx.select({ token: invoices.publicToken }).from(invoices).where(eq(invoices.id, o.invoiceId)) : [];
    const [plan] = o.subscriptionId ? await tx.select().from(S).where(eq(S.id, o.subscriptionId)) : [];
    return { o, org, token: inv?.token ?? null, plan: plan ?? null };
  });
  if (!(await rateLimit(`order-mail:${id}`, 5, 3600))) throw precondition("You've sent this a few times already. Try again in an hour.");
  const bad = await sendOrderEmail(f.org, f.o, f.token, f.plan);
  if (bad) throw precondition(bad);
  if (f.o.problem?.includes(NO_RECEIPT)) await agencyQuery(actor, "leads.edit", (tx) => tx.update(O).set({ problem: f.o.problem!.replace(NO_RECEIPT, "").trim() || null }).where(eq(O.id, id)));
}
