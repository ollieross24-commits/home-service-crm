import "server-only";
import { z } from "zod";
import { and, asc, count, desc, eq, gt, ilike, inArray, lt, ne, or, sql } from "drizzle-orm";
import { courseMembers, courses, invoices, organizations, outboundBookingTypes, outboundCoupons, outboundEmails, outboundOrders, outboundProducts, outboundProspects, outboundShops } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { firstNameOf } from "@/lib/outbound";
import { BACK, HOLD_MINUTES, MAX_CHARGE, MAX_EACH, MAX_LINES, MIN_CHARGE, cleanCode, orderSum, withShipping, type Coupon, type OrderLine } from "@/lib/shop";
import { signId, readSignedId } from "@/server/security/signed";
import { rateLimit } from "@/server/security/rate-limit";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { paymentProvider } from "@/server/integrations/payments";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { systemActor, type Actor } from "../_core/actor";
import { defineCommand, type CommandContext } from "../_core/command";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { enroll, learnUrl, sendCourseLink } from "../courses";
import { createCustomerInTx, findDuplicatesTx } from "../customers";
import { createInvoice, invoicePublicUrl, issueInTx } from "../invoices";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { cardAccountFor, recordPaidCheckout } from "../payments";
import { changeTags } from "./contacts";
import { agencyQuery, assertAgency, liveAgency, recordActivity, visitorCtx } from "./gate";
import { intakeProspect, plainName } from "./intake";
import { heldNow, shopFace, taxOn, type Product } from "./shop";

/**
 * Buying something. An order waits until Stripe itself says it was paid; only then does it get a number, an invoice, a
 * line in the books and whatever the buyer is due. Nothing a browser sends is believed: prices, stock and coupons are
 * looked up again, and only the checkout that belongs to an order can mark it paid.
 */
const O = outboundOrders;
const P = outboundProducts;
const C = outboundCoupons;
type Order = typeof O.$inferSelect;
type Org = typeof organizations.$inferSelect;

const orderToken = (id: string) => signId("order", id);
export const orderUrl = (id: string) => `${appUrl()}/order/${orderToken(id)}`;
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
const orderInput = z.object({
  shopId: z.uuid(),
  items: z.array(z.object({ id: z.uuid(), quantity: z.number().int().min(1).max(MAX_EACH) })).min(1, "Pick something first").max(MAX_LINES),
  coupon: z.string().max(60).default(""),
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a full email address, like name@business.com")),
  phone: z.string().trim().max(40).default(""),
  company: z.string().trim().max(120).default(""),
  shipTo: place.nullish(),
  /** Ticked: a clear yes to emails and texts. */
  agreed: z.boolean().default(false),
  /** What they saw as the total. Nobody is charged something else than that. */
  total: z.number().int().min(0),
  timezone: z.string().max(60).optional(),
  /** Where Stripe's back button leads: only the shop and landing pages. */
  back: z.string().regex(BACK),
});
export type OrderInput = z.input<typeof orderInput>;

export async function startOrder(raw: OrderInput, affiliate: string | null = null, now = new Date()): Promise<{ url: string }> {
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
  // Somebody trying again gets back what their last try was holding, and can't pay for both.
  const mine = await systemDb().select().from(O).where(and(eq(O.organizationId, shop.organizationId), eq(O.email, v.email), eq(O.status, "pending"), gt(O.expiresAt, now))).limit(10);
  for (const o of mine) await letGo(o, now);

  const { org, order, acct } = await withSystemTenant({ organizationId: shop.organizationId, userId: null }, async (tx) => {
    const org = await liveAgency(tx, shop.organizationId);
    if (!org) throw notFound("Shop");
    const want = new Map<string, number>();
    for (const i of v.items) want.set(i.id, Math.min(MAX_EACH, (want.get(i.id) ?? 0) + i.quantity));
    // Locked in the same order every time, so two people after the last one are served one after the other.
    const rows = await tx.select().from(P).where(and(eq(P.organizationId, org.id), eq(P.live, true), inArray(P.id, [...want.keys()]))).orderBy(asc(P.id)).for("update");
    if (rows.length !== want.size) throw conflict("Something you picked isn't for sale any more. Take another look at your order.");
    const held = await heldNow(tx, org.id, now);
    for (const p of rows) {
      if (p.stock === null) continue;
      const left = Math.max(0, p.stock - (held.get(p.id) ?? 0));
      if (left < want.get(p.id)!) throw conflict(left ? `There ${left === 1 ? "is" : "are"} only ${left} left of ${p.name}.` : `${p.name} is sold out.`);
    }
    // In the order they picked them.
    const lines: OrderLine[] = [...want].map(([id, quantity]) => {
      const p = rows.find((x) => x.id === id)!;
      return { productId: id, name: p.name, unitCents: p.priceCents, quantity, taxBps: taxOn(org, p) };
    });
    const ships = rows.some((p) => p.ships);
    if (ships && !v.shipTo) throw invalid("Enter the address to send it to", { line1: ["Enter the address to send it to"] });
    const coupon = v.coupon.trim() ? await usableCoupon(tx, org, v.coupon, now) : null;
    if (v.coupon.trim() && !coupon) throw invalid(BAD_CODE, { coupon: [BAD_CODE] });
    const sum = orderSum(lines, coupon, ships ? shop.shippingCents : 0);
    if (sum.totalCents !== v.total) throw conflict(`The price changed while you were here. The total is now ${formatMoney(sum.totalCents, org.currency)}. Look it over and press the button again.`);
    if (sum.totalCents > 0 && sum.totalCents < MIN_CHARGE) throw precondition("A card payment has to be at least $0.50.");
    if (sum.totalCents > MAX_CHARGE) throw precondition("That's more than one card payment can take. Please get in touch instead.");
    // A free order sends an email right away, so nobody can use it to fill somebody's inbox.
    if (sum.totalCents === 0 && !(await rateLimit(`order:free:${org.id}:${v.email}`, 5, 86400))) throw precondition("You've ordered this a few times today already. Look in your email.");
    const acct = cardAccountFor(org);
    if (sum.totalCents > 0 && (!acct || !provider.createOrderCheckout)) throw precondition("Card payments aren't switched on yet. Please get in touch instead.");

    const ctx = visitorCtx(tx, org.id);
    const what = itemsText(lines);
    const { prospect, isNew } = await intakeProspect(ctx, {
      name, company: v.company, email: v.email, phone: v.phone, timezone: v.timezone, city: v.shipTo?.city, source: `Order: ${what}`.slice(0, 120), affiliate,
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

  if (order.totalCents === 0) {
    // A code took everything off, so there's nothing to pay.
    await finish(order.id, null, now);
    return { url: `/order/${orderToken(order.id)}` };
  }
  try {
    const session = await provider.createOrderCheckout!({
      organizationId: org.id, orderId: order.id, buyerEmail: order.email, amountCents: order.totalCents, currency: order.currency, description: `Order from ${org.name}`.slice(0, 200),
      details: `${itemsText(order.lines)}${order.shippingCents ? ", shipping" : ""}${order.taxCents ? `, and ${formatMoney(order.taxCents, order.currency)} tax` : ""}`.slice(0, 480),
      successUrl: orderUrl(order.id), cancelUrl: `${orderUrl(order.id)}/cancel?to=${encodeURIComponent(v.back)}`, expiresAt: order.expiresAt, stripeAccount: acct!.account,
    });
    await systemDb().update(O).set({ checkoutRef: session.ref }).where(eq(O.id, order.id));
    return { url: session.url };
  } catch (e) {
    await systemDb().delete(O).where(and(eq(O.id, order.id), eq(O.status, "pending")));
    throw e;
  }
}

/** Closes the payment page of an order nobody paid yet, so what it was holding is for sale again. False when it can't be closed, like when it was just paid. */
async function letGo(o: Order, now = new Date()): Promise<boolean> {
  const provider = paymentProvider();
  if (o.status !== "pending" || !o.checkoutRef || !provider.cancelOrderCheckout) return false;
  try {
    await provider.cancelOrderCheckout(o.checkoutRef, o.providerAccount);
  } catch {
    return false;
  }
  await systemDb().update(O).set({ expiresAt: now }).where(and(eq(O.id, o.id), eq(O.status, "pending"), gt(O.expiresAt, now)));
  return true;
}

/** They pressed "back" on the payment page. */
export async function leaveOrder(token: string): Promise<boolean> {
  const id = readSignedId("order", token);
  const [o] = id ? await systemDb().select().from(O).where(eq(O.id, id)) : [];
  return o ? letGo(o) : false;
}

// ---- Paid ----

type Paid = { orderId: string; account: string | null; paymentRef: string; checkoutRef: string | null; amountCents: number; currency?: string | null; at: Date };

/** Stripe says an order was paid. Safe to call again for the same payment: only the first call does anything. */
export async function completeOrder(ev: Paid): Promise<string | null> {
  if (!z.uuid().safeParse(ev.orderId).success) return null;
  const [o] = await systemDb().select().from(O).where(eq(O.id, ev.orderId));
  // Only the Stripe account this order was started on may confirm it.
  if (!o || (o.providerAccount ?? null) !== ev.account) return null;
  await finish(o.id, ev, ev.at);
  return o.organizationId;
}

async function finish(orderId: string, ev: Paid | null, at: Date) {
  const [found] = await systemDb().select({ org: O.organizationId }).from(O).where(eq(O.id, orderId));
  const done = await withSystemTenant({ organizationId: found.org, userId: null }, async (tx) => {
    const [o] = await tx.select().from(O).where(and(eq(O.id, orderId), eq(O.organizationId, found.org))).for("update");
    if (!o || o.status === "paid") return null;
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, found.org));
    if (ev) {
      const wrong = o.checkoutRef && ev.checkoutRef && o.checkoutRef !== ev.checkoutRef ? "a different checkout" : ev.currency && ev.currency.toLowerCase() !== o.currency.toLowerCase() ? "a different currency" : ev.amountCents < o.totalCents ? "less than the price" : null;
      if (wrong) {
        const problem = `Stripe reported a payment for ${wrong} (${formatMoney(ev.amountCents, ev.currency?.toUpperCase() || o.currency)}). Look it up in Stripe before you hand anything over.`;
        await tx.update(O).set({ problem }).where(eq(O.id, o.id));
        return { org, o: { ...o, problem }, mismatch: true as const };
      }
    } else if (o.totalCents !== 0) return null;

    const visitor = visitorCtx(tx, org.id);
    const ctx: CommandContext = { tx, actor: systemActor(org), emit: visitor.emit };
    const number = await nextNumber(tx, org.id, "order");
    const what = itemsText(o.lines);
    const invoice = ev ? await bill(ctx, o, number, ev) : null;

    // What's left of each, and what the buyer is due.
    const ids = o.lines.map((l) => l.productId);
    const products = await tx.select().from(P).where(and(eq(P.organizationId, org.id), inArray(P.id, ids))).orderBy(asc(P.id)).for("update");
    const short: string[] = [];
    for (const l of o.lines) {
      const p = products.find((x) => x.id === l.productId);
      if (!p || p.stock === null) continue;
      if (p.stock < l.quantity) short.push(p.name);
      await tx.update(P).set({ stock: Math.max(0, p.stock - l.quantity) }).where(eq(P.id, p.id));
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

    const problem = short.length ? `Sold more than you had of ${short.join(", ")}.` : null;
    const [paid] = await tx.update(O).set({ status: "paid", number, paidAt: at, invoiceId: invoice?.id ?? null, prospectId: who.id, places, problem }).where(eq(O.id, o.id)).returning();
    await recordActivity(tx, visitor.actor, who.id, { kind: "order", title: `Bought ${what}`.slice(0, 200), detail: `${formatMoney(o.totalCents, o.currency)}, order ${number}`, link: `/outbound/shop/orders/${o.id}` });
    await visitor.emit({ type: "outbound.order_paid", entityType: "outbound_prospect", entityId: who.id, payload: { prospectId: who.id, orderId: o.id, productIds: ids, totalCents: o.totalCents } });
    return { org, o: paid, mismatch: false as const, who, mail, invoice, products };
  });
  scheduleEventProcessing();
  if (!done) return;
  // The order is safe. Nothing after this may undo it.
  const tell = (title: string, body: string) => {
    const n = { type: "outbound.order", title, body, link: `/outbound/shop/orders/${done.o.id}` };
    const owner = done.mismatch ? null : done.who.ownerId ?? done.products.find((p) => p.createdBy)?.createdBy;
    return (owner ? notifyUser(done.org.id, owner, n) : notifyMembersWithPermission(done.org.id, "leads.edit", n)).catch((e) => console.error("order alert", e));
  };
  if (done.mismatch) return void (await tell("A payment doesn't match its order", done.o.problem!));
  const unsent = await sendOrderEmail(done.org, done.o, done.invoice?.token ?? null).catch((e) => (console.error("order email", e), "It didn't go out."));
  if (unsent) {
    // The buyer was promised one, so a person has to know.
    done.o.problem = [done.o.problem, NO_RECEIPT].filter(Boolean).join(" ");
    await systemDb().update(O).set({ problem: done.o.problem }).where(eq(O.id, done.o.id));
  }
  for (const { c, m } of done.mail) if (c.live) await sendCourseLink(done.org, c, m).catch((e) => console.error("course link", e));
  await tell(`${formatMoney(done.o.totalCents, done.o.currency)} order from ${done.who.contactName ?? done.who.company}`, [`${itemsText(done.o.lines)}.`, done.o.shipTo ? "It needs to be sent." : null, done.o.problem].filter(Boolean).join(" "));
}

/** The invoice behind a paid order, so tax, refunds and the books work the way they do for everything else. */
async function bill(ctx: CommandContext, o: Order, number: number, ev: Paid) {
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
const NO_RECEIPT = "Their receipt didn't go out by email. Check your email settings, then send it again from here.";

async function sendOrderEmail(org: Org, o: Order, invoiceToken: string | null): Promise<string | null> {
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
  const r = await sendEmail({
    organizationId: org.id,
    to: o.email,
    subject: `Your order from ${org.name}`,
    category: "order.receipt",
    entityType: "outbound_order",
    entityId: o.id,
    replyTo: org.email ?? undefined,
    html: emailLayout({
      businessName: org.name,
      heading: `Order ${o.number}`,
      bodyHtml: `<p>${escapeHtml(hi)}, thanks for your order. Everything that comes with it is on your order page.</p><table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:16px 0">${lines.map(([a, b]) => row(a, b)).join("")}${row(o.totalCents ? "Total paid" : "Total", money(o.totalCents), true)}</table>${invoice ? `<p><a href="${escapeHtml(invoice)}">See the invoice</a></p>` : ""}`,
      action: { label: "Open your order", url: orderUrl(o.id) },
      footer: "Keep this email. Anyone with the link can open your order.",
    }),
    text: [`${hi}, thanks for your order from ${org.name}.`, "", ...lines.map(([a, b]) => `${a}: ${b}`), `${o.totalCents ? "Total paid" : "Total"}: ${money(o.totalCents)}`, "", `Open your order: ${orderUrl(o.id)}`, ...(invoice ? [`Invoice: ${invoice}`] : [])].join("\n"),
  });
  return r.status === "sent" ? null : r.error ?? "It didn't go out.";
}

// ---- Not paid ----

/** People who started to pay and didn't finish. What they picked is for sale again, and a workflow can follow up. */
export async function sweepOrders(now = new Date()): Promise<number> {
  const late = await systemDb().select({ id: O.id, org: O.organizationId }).from(O).where(and(eq(O.status, "pending"), lt(O.expiresAt, new Date(now.getTime() - 5 * 60_000)))).orderBy(asc(O.expiresAt)).limit(200);
  let n = 0;
  for (const x of late)
    await withSystemTenant({ organizationId: x.org, userId: null }, async (tx) => {
      const [o] = await tx.update(O).set({ status: "left" }).where(and(eq(O.id, x.id), eq(O.status, "pending"))).returning();
      if (!o) return;
      n++;
      // Stripe did report something for this one, so nobody is told they didn't pay.
      if (!o.prospectId || o.problem) return;
      // They tried again, so the later order speaks for them.
      if ((await tx.select({ id: O.id }).from(O).where(and(eq(O.prospectId, o.prospectId), eq(O.organizationId, x.org), ne(O.id, o.id), gt(O.createdAt, o.createdAt))).limit(1)).length) return;
      const ctx = visitorCtx(tx, x.org);
      await recordActivity(tx, ctx.actor, o.prospectId, { kind: "order", title: `Started to pay for ${itemsText(o.lines)}, didn't finish`.slice(0, 200), detail: formatMoney(o.totalCents, o.currency), link: `/outbound/shop/orders/${o.id}` });
      await ctx.emit({ type: "outbound.order_left", entityType: "outbound_prospect", entityId: o.prospectId, payload: { prospectId: o.prospectId, orderId: o.id, productIds: o.lines.map((l) => l.productId) } });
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
  const refunded = !!inv && o.totalCents > 0 && inv.refunded >= o.totalCents;
  const base = {
    org: { ...shopFace(org), email: org.email }, style: shop.style, shopId: shop.id, slug: shop.slug, shop: shop.live ? shop.slug : null,
    // A payment that didn't match is looked at by a person, so the buyer isn't told that nothing was charged.
    state: (refunded ? "refunded" : o.status !== "paid" && o.problem ? "pending" : o.status) as "pending" | "paid" | "left" | "refunded",
    number: o.number, lines: o.lines, itemsCents: o.itemsCents, discountCents: o.discountCents, couponCode: o.couponCode, shippingCents: o.shippingCents, taxCents: o.taxCents, totalCents: o.totalCents, currency: o.currency,
    // Only the town: this link can be passed on.
    ship: o.shipTo ? { city: o.shipTo.city, sentAt: o.shippedAt } : null,
    receipt: true,
    due: [] as Due[],
  };
  if (base.state !== "paid") return base;
  // Never promise an email that didn't go out.
  const [mail] = await db.select({ status: outboundEmails.status }).from(outboundEmails).where(and(eq(outboundEmails.organizationId, org.id), eq(outboundEmails.entityType, "outbound_order"), eq(outboundEmails.entityId, o.id))).orderBy(desc(outboundEmails.createdAt)).limit(1);
  base.receipt = !mail || !["not_sent", "failed", "bounced"].includes(mail.status);
  const products = await db.select().from(P).where(and(eq(P.organizationId, org.id), inArray(P.id, o.lines.map((l) => l.productId))));
  for (const l of o.lines) {
    const p = products.find((x) => x.id === l.productId);
    if (p) base.due.push(await whatsDue(db, org, o, p));
  }
  base.due = base.due.filter((d) => d.thanks || d.link || d.course || d.booking);
  return base;
}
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
    const [t] = await db.select({ slug: outboundBookingTypes.slug, name: outboundBookingTypes.name }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, p.bookingId), eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true)));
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
      .select({ id: O.id, number: O.number, status: O.status, lines: O.lines, name: O.name, totalCents: O.totalCents, currency: O.currency, createdAt: O.createdAt, paidAt: O.paidAt, needsSending: sql<boolean>`${O.shipTo} is not null and ${O.shippedAt} is null`, problem: O.problem, refundedCents: sql<number>`coalesce(${invoices.amountRefundedCents}, 0)::bigint`.mapWith(Number) })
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
    return { ...r, url: r.order.status === "paid" ? orderUrl(r.order.id) : null };
  });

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
  run: async ({ tx, actor }, { id, sent }) => {
    const o = await ownOrder(tx, actor, id);
    if (o.status !== "paid" || !o.shipTo) throw precondition("There's nothing to send for this order.");
    await tx.update(O).set({ shippedAt: sent ? o.shippedAt ?? new Date() : null }).where(eq(O.id, id));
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

/** Sends the receipt again, to the address on the order. */
export async function resendOrder(actor: Actor, id: string) {
  const f = await agencyQuery(actor, "leads.edit", async (tx) => {
    const o = await ownOrder(tx, actor, z.uuid().parse(id));
    if (o.status !== "paid") throw precondition("It isn't paid yet.");
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const [inv] = o.invoiceId ? await tx.select({ token: invoices.publicToken }).from(invoices).where(eq(invoices.id, o.invoiceId)) : [];
    return { o, org, token: inv?.token ?? null };
  });
  if (!(await rateLimit(`order-mail:${id}`, 5, 3600))) throw precondition("You've sent this a few times already. Try again in an hour.");
  const bad = await sendOrderEmail(f.org, f.o, f.token);
  if (bad) throw precondition(bad);
  if (f.o.problem?.includes(NO_RECEIPT)) await agencyQuery(actor, "leads.edit", (tx) => tx.update(O).set({ problem: f.o.problem!.replace(NO_RECEIPT, "").trim() || null }).where(eq(O.id, id)));
}

/** What a prospect bought, for their record. */
export const prospectOrders = (tx: Tx, organizationId: string, prospectId: string) =>
  tx.select({ id: O.id, number: O.number, lines: O.lines, totalCents: O.totalCents, currency: O.currency, paidAt: O.paidAt }).from(O).where(and(eq(O.organizationId, organizationId), eq(O.prospectId, prospectId), eq(O.status, "paid"))).orderBy(desc(O.paidAt)).limit(20);
