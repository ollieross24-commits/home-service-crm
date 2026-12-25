import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { courseMembers, customers, domainEvents, invoices, notifications, organizations, outboundActivity, outboundCoupons, outboundOrders, outboundProducts, outboundProspects, payments } from "@/server/db/schema";
import { trialBalance } from "@/server/domain/accounting";
import { saveCourse, setCourseLive } from "@/server/domain/courses";
import { createCustomer } from "@/server/domain/customers";
import { addProspect, checkCoupon, cartProducts, clearOrderProblem, deleteProduct, leaveOrder, listOrders, moveProduct, orderDetail, orderUrl, publicOrder, publicPage, publicProduct, publicShop, resendOrder, saveCoupon, savePage, saveProduct, saveShop, setConsent, setOrderSent, setPageLive, setProductLive, setShopLive, shopHome, startOrder, sweepOrders, type OrderInput, type ProductInput } from "@/server/domain/outbound";
import { handleProviderEvent } from "@/server/domain/payments";
import { setPaymentProviderForTests, type OrderCheckoutRequest, type PaymentProvider } from "@/server/integrations/payments";
import { computeTotals } from "@/lib/money";
import { DEFAULT_STYLE, startForm } from "@/lib/landing-pages";
import { newLesson, newSection } from "@/lib/courses";
import { BACK, cleanCode, couponOff, orderSum, productProblem, readCart, withShipping, type OrderLine } from "@/lib/shop";
import { triggerMatches } from "@/lib/outbound-workflows";
import { addMember, createOrgWithOwner } from "../support/factories";
import { createAgency } from "../support/agency";

const mail = vi.hoisted(() => ({ sent: [] as { to: string | string[]; subject: string; html: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));

const own = vi.hoisted(() => ({ email: true }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" && own.email ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const seen: OrderCheckoutRequest[] = [];
const closed: string[] = [];
const alreadyPaid = new Set<string>();
const fake: PaymentProvider = {
  name: "stripe",
  isConfigured: () => true,
  createCheckout: async () => { throw new Error("not used"); },
  createOrderCheckout: async (req) => (seen.push(req), { url: `https://checkout.test/${req.orderId}`, ref: `cs_${req.orderId}` }),
  cancelOrderCheckout: async (ref) => {
    if (alreadyPaid.has(ref)) throw new Error("This Session is already complete");
    closed.push(ref);
  },
  refund: async () => ({ ref: "re_x", status: "pending" }),
  parseWebhook: async () => { throw new Error("not used"); },
};
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  setPaymentProviderForTests(fake);
  mail.sent.length = seen.length = closed.length = 0;
  alreadyPaid.clear();
  own.email = true;
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setPaymentProviderForTests(null);
});

const rnd = () => Math.random().toString(36).slice(2, 9);
type Agency = Awaited<ReturnType<typeof createAgency>>;
const agency = () => createAgency(`Shop ${rnd()}`);
const PRODUCT: ProductInput = { name: "Listing tune-up", summary: "We fix your Google listing.", body: "", imageId: "", imageAlt: "", price: "200", taxable: true, ships: false, stock: "", listed: true, thanks: "", link: "", linkLabel: "", courseId: "", bookingId: "", tag: "", addonId: "", addonText: "" };
const sell = async (a: Agency, o: Partial<ProductInput> = {}, live = true) => {
  const p = await saveProduct.orThrow(a.actor, { ...PRODUCT, ...o });
  if (live) await setProductLive.orThrow(a.actor, { id: p.id, live: true });
  return p;
};
const shopOf = async (a: Agency) => (await shopHome(a.actor)).shop;
const settings = async (a: Agency, o: object = {}) => {
  const s = await shopOf(a);
  await saveShop.orThrow(a.actor, { title: s.title, slug: s.slug, intro: "", style: DEFAULT_STYLE, shipping: "0", terms: "", ...o });
};
const SHIP = { line1: "1 Main St", line2: "", city: "Summerside", region: "PE", postalCode: "C1N 1A1", country: "CA" as const };
/** Orders the way the form does: with the total the buyer was shown. */
const order = async (a: Agency, ids: (string | [string, number])[], total: number, o: Partial<OrderInput> = {}) => {
  const s = await shopOf(a);
  const { url } = await startOrder({ shopId: s.id, items: ids.map((x) => (typeof x === "string" ? { id: x, quantity: 1 } : { id: x[0], quantity: x[1] })), name: "Bea Buyer", email: `bea${rnd()}@x.test`, total, back: `/shop/${s.slug}/cart`, ...o });
  return { url, id: url.split("/").pop()! };
};
const pay = (id: string, amountCents: number, o: { ref?: string; checkout?: string; currency?: string; account?: string | null; event?: string } = {}) =>
  handleProviderEvent("stripe", o.event ?? `evt_${rnd()}`, "checkout.session.completed", {}, { kind: "payment.succeeded", eventId: "e", organizationId: null, invoiceId: null, orderId: id, checkoutRef: o.checkout ?? `cs_${id}`, paymentRef: o.ref ?? `pi_${id}`, amountCents, currency: o.currency ?? "cad", tipCents: 0, feeCents: null, at: new Date() }, o.account ?? null);
/** What buyers got. The team's own alerts aren't in here. */
const toBuyers = () => mail.sent.filter((m) => [m.to].flat().every((x) => x.endsWith("@x.test")));
const row = async (id: string) => (await systemDb().select().from(outboundOrders).where(eq(outboundOrders.id, id)))[0];
const token = (id: string) => orderUrl(id).split("/").pop()!;
const page = async (id: string) => (await publicOrder(token(id)))!;
const course = async (a: Agency, live = true) => {
  const { id } = await saveCourse.orThrow(a.actor, { title: `Course ${rnd()}`, summary: "", coverId: "", sections: [{ ...newSection(rnd()), title: "One", lessons: [{ ...newLesson("text"), title: "First", body: "Read this" }] }], open: false, forClients: false, inOrder: false, passPercent: 80, certificate: false, talk: false, tag: "" } as never);
  if (live) await setCourseLive.orThrow(a.actor, { id, live: true });
  return id;
};

describe("what an order comes to", () => {
  const line = (unitCents: number, quantity = 1, taxBps: number | null = 1500, productId = "a"): OrderLine => ({ productId, name: "x", unitCents, quantity, taxBps });
  it("takes a code off only what it's for, never off shipping", () => {
    const lines = [line(10000), line(5000, 2, 1500, "b")];
    expect(couponOff(lines, { code: "A", percent: 10, amountCents: null, productId: null })).toBe(2000);
    expect(couponOff(lines, { code: "A", percent: 10, amountCents: null, productId: "b" })).toBe(1000);
    expect(couponOff(lines, { code: "A", percent: null, amountCents: 99999, productId: "b" })).toBe(10000);
    expect(orderSum([line(1000)], { code: "A", percent: 100, amountCents: null, productId: null }, 500)).toMatchObject({ itemsCents: 1000, discountCents: 1000, shippingCents: 500, totalCents: 575 });
  });
  it("always matches what the invoice will say", () => {
    for (let i = 0; i < 300; i++) {
      const lines = Array.from({ length: 1 + (i % 4) }, (_, n) => line(50 + Math.floor(Math.random() * 90000), 1 + Math.floor(Math.random() * 5), Math.random() < 0.3 ? null : 1500, String(n)));
      const ship = i % 3 ? 0 : 1234;
      const sum = orderSum(lines, i % 2 ? { code: "A", percent: 1 + (i % 100), amountCents: null, productId: i % 5 ? null : "0" } : null, ship);
      const again = computeTotals(withShipping(lines, ship).map((l) => ({ quantity: l.quantity, unitPriceCents: l.unitCents, taxRateBps: l.taxBps, included: true })), sum.discountCents ? { type: "amount", cents: sum.discountCents } : null);
      expect(sum.totalCents).toBe(again.totalCents);
      expect(sum.itemsCents - sum.discountCents + sum.shippingCents + sum.taxCents).toBe(sum.totalCents);
    }
  });
  it("reads a cart somebody has changed by hand, and codes however they're typed", () => {
    expect(readCart('[{"id":"a","quantity":2},{"id":5,"quantity":1},{"id":"b","quantity":-1},{"id":"c","quantity":1000}]')).toEqual([{ id: "a", quantity: 2 }, { id: "c", quantity: 99 }]);
    for (const bad of [null, "", "{", "{}", "null", "[null]"]) expect(readCart(bad)).toEqual([]);
    expect(cleanCode(" spring-20 ")).toBe("SPRING20");
    expect(productProblem({ name: "A", priceCents: 49, summary: "x", body: "" })).toMatch(/at least/);
  });
  it("only sends people back to the shop or a landing page", () => {
    for (const good of ["/shop/ross/cart", "/shop/ross", "/l/free-audit"]) expect(BACK.test(good)).toBe(true);
    for (const bad of ["//evil.test", "https://evil.test", "/shop/ross/cart?x=//evil", "/settings", "/shop/../settings", "/l/a\n/b", "/shop/a/b/c"]) expect(BACK.test(bad)).toBe(false);
  });
});

describe("the shop", () => {
  it("opens once something is on sale, and shows only what's listed", async () => {
    const a = await agency();
    const { slug } = await shopOf(a);
    await expect(setShopLive.orThrow(a.actor, { live: true })).rejects.toThrow(/on sale first/);
    const one = await sell(a);
    const quiet = await sell(a, { name: "By link", listed: false });
    const draft = await sell(a, { name: "Not yet" }, false);
    expect(await publicShop(slug)).toBeNull();
    await setShopLive.orThrow(a.actor, { live: true });
    expect((await publicShop(slug))!.products.map((p) => p.name)).toEqual(["Listing tune-up"]);
    // Somebody with the link can still buy the one that isn't listed.
    expect((await publicProduct(slug, quiet.slug))!.listed).toBe(false);
    expect(await publicProduct(slug, draft.slug)).toBeNull();
    expect((await cartProducts(slug, [one.id, draft.id, "nonsense"]))!.products.map((p) => p.id)).toEqual([one.id]);
    // Nothing private goes along to the public.
    expect(JSON.stringify(await publicProduct(slug, one.slug))).not.toMatch(/thanks|createdBy|"stock"|organizationId/);
  });

  it("keeps addresses apart, keeps what's on sale complete, and moves things around", async () => {
    const a = await agency();
    const one = await sell(a);
    const two = await sell(a);
    expect(two.slug).toBe(`${one.slug}-2`);
    await expect(saveProduct.orThrow(a.actor, { ...PRODUCT, id: two.id, slug: one.slug })).rejects.toThrow(/that address/);
    await expect(saveProduct.orThrow(a.actor, { ...PRODUCT, slug: "cart" })).rejects.toThrow(/that address/);
    await expect(saveProduct.orThrow(a.actor, { ...PRODUCT, id: one.id, summary: "" })).rejects.toThrow(/Say what they get/);
    for (const link of ["javascript:alert(1)", "http://a.test", "https://a.test/\"onx"]) await expect(saveProduct.orThrow(a.actor, { ...PRODUCT, link })).rejects.toThrow();
    await expect(saveProduct.orThrow(a.actor, { ...PRODUCT, price: "0.49" })).rejects.toThrow();
    await moveProduct.orThrow(a.actor, { id: two.id, by: -1 });
    expect((await shopHome(a.actor)).products.map((p) => p.id)).toEqual([two.id, one.id]);
  });

  it("belongs to the agency alone", async () => {
    const [a, b] = [await agency(), await agency()];
    const p = await sell(a);
    const c = await course(a);
    // Another agency can't reach it, sell from it, or point at its things.
    for (const go of [() => saveProduct.orThrow(b.actor, { ...PRODUCT, id: p.id }), () => setProductLive.orThrow(b.actor, { id: p.id, live: false }), () => deleteProduct.orThrow(b.actor, { id: p.id }), () => saveProduct.orThrow(b.actor, { ...PRODUCT, addonId: p.id }), () => saveProduct.orThrow(b.actor, { ...PRODUCT, courseId: c }), () => saveCoupon.orThrow(b.actor, { code: "AAAA", kind: "percent", value: "10", productId: p.id, maxUses: "", endsOn: "" })]) await expect(go()).rejects.toThrow(/not found|couldn't find/i);
    const sb = await shopOf(b);
    await expect(startOrder({ shopId: sb.id, items: [{ id: p.id, quantity: 1 }], name: "Bea", email: "b@x.test", total: 23000, back: "/shop/abc" })).rejects.toThrow(/isn't for sale/);
    expect((await cartProducts(sb.slug, [p.id]))!.products).toEqual([]);
    const sa = await shopOf(a);
    const o = await order(a, [p.id], 23000);
    await expect(orderDetail(b.actor, (await row(seen[0].orderId)).id)).rejects.toThrow(/not found|couldn't find/i);
    expect(o.url).toContain("checkout.test");
    // Nor can a business that isn't an agency, or a member without the permission.
    const { actor } = await createOrgWithOwner();
    await expect(shopHome(actor)).rejects.toThrow();
    await expect(saveProduct.orThrow(actor, PRODUCT)).rejects.toThrow();
    const tech = await addMember(a.actor, "technician", "Tim Tech");
    await expect(saveProduct.orThrow(tech.actor, PRODUCT)).rejects.toThrow();
    await expect(listOrders(tech.actor)).rejects.toThrow();
    // An agency that isn't the platform owner's any more sells nothing.
    await systemDb().update(organizations).set({ billingStatus: "active" }).where(eq(organizations.id, a.organizationId));
    expect(await publicProduct(sa.slug, p.slug)).toBeNull();
    await expect(startOrder({ shopId: sa.id, items: [{ id: p.id, quantity: 1 }], name: "Bea", email: "b@x.test", total: 23000, back: "/shop/abc" })).rejects.toThrow();
  });
});

describe("paying", () => {
  it("waits for Stripe, then hands everything over once and books it", async () => {
    const a = await agency();
    await settings(a, { shipping: "10" });
    const c = await course(a);
    const p = await sell(a, { stock: "5", ships: true, courseId: c, thanks: "We start Monday.", link: "https://files.test/checklist", linkLabel: "Get the checklist", tag: "buyer" });
    await saveCoupon.orThrow(a.actor, { code: "save10", kind: "percent", value: "10", productId: "", maxUses: "", endsOn: "" });
    // 2 × 200 − 40 + 10 = 370, and 15% tax.
    await order(a, [[p.id, 2]], 42550, { email: "BEA@x.test", phone: "902 555 0142", company: "Bea's Roofs", coupon: "Save-10", shipTo: SHIP });
    const [req] = seen;
    expect(req).toMatchObject({ amountCents: 42550, buyerEmail: "bea@x.test", stripeAccount: null, currency: "CAD" });
    expect(req.cancelUrl).toMatch(/\/order\/[^/]+\/cancel\?to=%2Fshop%2F/);

    const waiting = await page(req.orderId);
    expect(waiting).toMatchObject({ state: "pending", due: [], number: null });
    expect(JSON.stringify(waiting)).not.toMatch(/files\.test|We start Monday|bea@x|1 Main/i);
    expect(mail.sent).toHaveLength(0);
    expect((await listOrders(a.actor)).rows).toHaveLength(0);

    expect(await pay(req.orderId, 42550)).toBe("processed");
    await pay(req.orderId, 42550);
    await pay(req.orderId, 42550, { ref: "pi_other" });

    const o = await row(req.orderId);
    expect(o).toMatchObject({ status: "paid", number: 1, problem: null });
    const [inv] = await systemDb().select().from(invoices).where(eq(invoices.id, o.invoiceId!));
    expect(inv).toMatchObject({ status: "paid", totalCents: 42550, amountPaidCents: 42550, taxCents: 5550, discountCents: 4000 });
    expect(await systemDb().select().from(payments).where(eq(payments.invoiceId, inv.id))).toHaveLength(1);
    expect((await trialBalance(a.actor)).balanced).toBe(true);
    const [cust] = await systemDb().select().from(customers).where(eq(customers.id, inv.customerId));
    expect(cust).toMatchObject({ email: "bea@x.test", companyName: "Bea's Roofs", smsOptIn: false, emailOptIn: false });
    expect((await systemDb().select().from(outboundProducts).where(eq(outboundProducts.id, p.id)))[0].stock).toBe(3);

    const [who] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, o.prospectId!));
    expect(who).toMatchObject({ consentBasis: "customer", tags: ["buyer"] });
    const acts = await systemDb().select().from(outboundActivity).where(and(eq(outboundActivity.prospectId, who.id), eq(outboundActivity.kind, "order")));
    expect(acts.map((x) => x.title)).toEqual(["Bought 2 × Listing tune-up"]);
    const evs = (await systemDb().select().from(domainEvents).where(eq(domainEvents.organizationId, a.organizationId))).filter((e) => e.type === "outbound.order_paid");
    expect(evs).toHaveLength(1);
    expect(triggerMatches({ type: "bought", value: p.id, rules: [] } as never, evs[0].type, evs[0].payload as never)).toBe(true);
    expect(triggerMatches({ type: "bought", value: crypto.randomUUID(), rules: [] } as never, evs[0].type, evs[0].payload as never)).toBe(false);
    expect(await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), eq(notifications.type, "outbound.order")))).toHaveLength(1);

    const got = await page(o.id);
    expect(got).toMatchObject({ state: "paid", number: 1, ship: { city: "Summerside", sentAt: null } });
    expect(got.due[0]).toMatchObject({ thanks: "We start Monday.", link: { url: "https://files.test/checklist", label: "Get the checklist" } });
    expect(got.due[0].course!.url).toContain("/learn/");
    expect(JSON.stringify(got)).not.toMatch(/bea@x|1 Main|5550142/i);

    expect(toBuyers().map((m) => [m.to, m.subject].flat())).toEqual([["bea@x.test", `Your order from ${(await shopOf(a)).title}`]]);
    expect(toBuyers()[0].html).toContain("$425.50");
    expect(toBuyers()[0].text).toContain(orderUrl(o.id));

    await setOrderSent.orThrow(a.actor, { id: o.id, sent: true });
    expect((await page(o.id)).ship!.sentAt).toBeTruthy();
    await expect(deleteProduct.orThrow(a.actor, { id: p.id })).rejects.toThrow(/Somebody bought this/);
    const list = await listOrders(a.actor, { q: "bea@x" });
    expect(list.rows).toHaveLength(1);
    expect(list.stats).toMatchObject({ soldCents: 37000, paid: 1, toSend: 0 });
  });

  it("won't take a price, a quantity or a code the server doesn't agree with", async () => {
    const a = await agency();
    const p = await sell(a, { stock: "3" });
    await expect(order(a, [p.id], 100)).rejects.toThrow(/total is now \$230\.00/);
    await expect(order(a, [[p.id, 4]], 92000)).rejects.toThrow(/only 3 left/);
    await expect(order(a, [p.id], 23000, { coupon: "NOPE" })).rejects.toThrow(/doesn't work/);
    await expect(order(a, [p.id], 23000, { back: "https://evil.test" })).rejects.toThrow();
    await expect(order(a, [p.id], 23000, { email: "nope" })).rejects.toThrow(/email/);
    await setProductLive.orThrow(a.actor, { id: p.id, live: false });
    await expect(order(a, [p.id], 23000)).rejects.toThrow(/isn't for sale/);
    expect(seen).toHaveLength(0);
    const ships = await sell(a, { ships: true });
    await expect(order(a, [ships.id], 23000)).rejects.toThrow(/address/);
    await expect(order(a, [ships.id], 23000, { shipTo: { ...SHIP, postalCode: "12345" } })).rejects.toThrow(/postal/);
    await expect(order(a, [[(await sell(a, { price: "50000", taxable: false })).id, 40]], 200_000_000)).rejects.toThrow(/more than one card payment/);
  });

  it("doesn't believe a payment from another account, for another checkout, in other money, or that's too small", async () => {
    const a = await agency();
    const p = await sell(a);
    await order(a, [p.id], 23000);
    const { orderId } = seen[0];
    await pay(orderId, 23000, { account: "acct_evil" });
    expect((await row(orderId)).problem).toBeNull();
    for (const [amount, o, why] of [[23000, { checkout: "cs_other" }, /different checkout/], [23000, { currency: "jpy" }, /different currency/], [2300, {}, /less than the price/]] as const) {
      await pay(orderId, amount, o);
      expect((await row(orderId)).status).toBe("pending");
      expect((await row(orderId)).problem).toMatch(why);
    }
    // The buyer isn't told that nothing was charged, and nobody follows up as if they left.
    await sweepOrders(new Date(Date.now() + 3600_000));
    expect((await page(orderId)).state).toBe("pending");
    expect((await systemDb().select().from(domainEvents).where(eq(domainEvents.organizationId, a.organizationId))).filter((e) => e.type === "outbound.order_left")).toHaveLength(0);
    await clearOrderProblem.orThrow(a.actor, { id: orderId });
    // The right payment still works, even after the hold ran out.
    await pay(orderId, 23000);
    expect((await row(orderId)).status).toBe("paid");
    expect(await pay(crypto.randomUUID(), 100)).toBe("processed");
    expect(await pay("not-an-id", 100)).toBe("processed");
  });

  it("stops showing what they bought once all of it is refunded", async () => {
    const a = await agency();
    const p = await sell(a, { link: "https://files.test/secret", thanks: "Here you go" });
    await order(a, [p.id], 23000);
    const { orderId } = seen[0];
    await pay(orderId, 23000);
    const refund = (amountCents: number, n: number) => handleProviderEvent("stripe", `evt_r${n}_${orderId}`, "refund.updated", {}, { kind: "refund.updated", eventId: "e", paymentRef: `pi_${orderId}`, refundRef: `re_${n}_${orderId}`, amountCents, status: "succeeded", at: new Date() });
    await refund(3000, 1);
    expect((await page(orderId)).state).toBe("paid");
    await refund(20000, 2);
    const gone = await page(orderId);
    expect(gone).toMatchObject({ state: "refunded", due: [] });
    expect(JSON.stringify(gone)).not.toContain("files.test");
    expect((await listOrders(a.actor)).rows[0].refundedCents).toBe(23000);
  });
});

describe("the last one", () => {
  it("goes to one of two people, and comes back when the first one gives up", async () => {
    const a = await agency();
    const p = await sell(a, { stock: "1" });
    const { slug } = await shopOf(a);
    const both = await Promise.allSettled([order(a, [p.id], 23000), order(a, [p.id], 23000)]);
    expect(both.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await publicProduct(slug, p.slug))!.product.left).toBe(0);
    // Back from Stripe: it's for sale again right away, and the old payment page is closed.
    expect(await leaveOrder(token(seen[0].orderId))).toBe(true);
    expect(closed).toEqual([`cs_${seen[0].orderId}`]);
    expect((await publicProduct(slug, p.slug))!.product.left).toBe(1);
    expect(await leaveOrder("made-up.token")).toBe(false);
    expect(await leaveOrder(token(crypto.randomUUID()))).toBe(false);
  });

  it("doesn't hold it against somebody who tries again, but never lets go of a paid one", async () => {
    const a = await agency();
    const p = await sell(a, { stock: "1" });
    await order(a, [p.id], 23000, { email: "again@x.test" });
    await order(a, [p.id], 23000, { email: "Again@x.test" });
    expect(closed).toEqual([`cs_${seen[0].orderId}`]);
    // Stripe says this one was just paid, so it can't be closed.
    alreadyPaid.add(`cs_${seen[1].orderId}`);
    expect(await leaveOrder(token(seen[1].orderId))).toBe(false);
    await expect(order(a, [p.id], 23000, { email: "again@x.test" })).rejects.toThrow(/sold out/);
    await pay(seen[1].orderId, 23000);
    expect(await leaveOrder(token(seen[1].orderId))).toBe(false);
    expect((await row(seen[1].orderId)).status).toBe("paid");
    // The first one was paid anyway, somehow. It counts, and a person is told.
    await pay(seen[0].orderId, 23000);
    expect(await row(seen[0].orderId)).toMatchObject({ status: "paid", problem: expect.stringMatching(/Sold more than you had/) });
  });

  it("follows up once with somebody who left, not with somebody who bought after all", async () => {
    const a = await agency();
    const p = await sell(a);
    const later = new Date(Date.now() + 3600_000);
    await order(a, [p.id], 23000, { email: "left@x.test" });
    await order(a, [p.id], 23000, { email: "bought@x.test" });
    await order(a, [p.id], 23000, { email: "bought@x.test" });
    await pay(seen[2].orderId, 23000);
    expect(await sweepOrders(new Date())).toBe(0);
    await sweepOrders(later);
    await sweepOrders(later);
    const left = (await systemDb().select().from(domainEvents).where(eq(domainEvents.organizationId, a.organizationId))).filter((e) => e.type === "outbound.order_left");
    expect(left).toHaveLength(1);
    expect((left[0].payload as { orderId: string }).orderId).toBe(seen[0].orderId);
    expect((await page(seen[0].orderId)).state).toBe("left");
    expect((await listOrders(a.actor, { state: "left" })).stats.left).toBe(2);
  });
});

describe("codes", () => {
  it("stop at their limit, on their last day, and when switched off", async () => {
    const a = await agency();
    const p = await sell(a, { taxable: false });
    const s = await shopOf(a);
    const make = (o: object) => saveCoupon.orThrow(a.actor, { code: "ONCE", kind: "amount", value: "50", productId: "", maxUses: "1", endsOn: "", ...o });
    const { id } = await make({});
    await expect(make({ code: "o-n-c-e" })).rejects.toThrow(/already have/);
    for (const bad of [{ code: "x1" }, { code: "PCT", kind: "percent", value: "101" }, { code: "PCT", kind: "percent", value: "12.5" }, { code: "PCT", kind: "percent", value: "0" }]) await expect(make(bad)).rejects.toThrow();
    expect(await checkCoupon(s.id, "once")).toEqual({ code: "ONCE", percent: null, amountCents: 5000, productId: null });
    // Two people at once: only one gets it.
    const both = await Promise.allSettled([order(a, [p.id], 15000, { coupon: "ONCE" }), order(a, [p.id], 15000, { coupon: "ONCE" })]);
    expect(both.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(checkCoupon(s.id, "ONCE")).rejects.toThrow(/doesn't work/);
    await make({ id, maxUses: "", endsOn: "2020-01-01" });
    await expect(checkCoupon(s.id, "ONCE")).rejects.toThrow(/doesn't work/);
    await make({ id, maxUses: "" });
    await systemDb().update(outboundCoupons).set({ active: false }).where(eq(outboundCoupons.id, id));
    await expect(checkCoupon(s.id, "ONCE")).rejects.toThrow(/doesn't work/);
    // A code from one agency means nothing at another.
    await systemDb().update(outboundCoupons).set({ active: true }).where(eq(outboundCoupons.id, id));
    await expect(checkCoupon((await shopOf(await agency())).id, "ONCE")).rejects.toThrow(/doesn't work/);
  });

  it("can make an order free: no card, no invoice, and not without end", async () => {
    const a = await agency();
    const p = await sell(a);
    await saveCoupon.orThrow(a.actor, { code: "GIFT", kind: "percent", value: "100", productId: "", maxUses: "", endsOn: "" });
    const o = await order(a, [p.id], 0, { coupon: "GIFT", email: "free@x.test" });
    expect(o.url).toMatch(/^\/order\//);
    expect(seen).toHaveLength(0);
    expect(await publicOrder(o.id)).toMatchObject({ state: "paid", totalCents: 0 });
    expect(toBuyers()).toHaveLength(1);
    expect(await systemDb().select().from(invoices).where(eq(invoices.organizationId, a.organizationId))).toHaveLength(0);
    // Getting something free isn't buying, so it doesn't count as a customer's OK.
    expect((await systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, a.organizationId)))[0].consentBasis).toBe("inquiry");
    for (let i = 0; i < 4; i++) await order(a, [p.id], 0, { coupon: "GIFT", email: "free@x.test" });
    await expect(order(a, [p.id], 0, { coupon: "GIFT", email: "free@x.test" })).rejects.toThrow(/a few times today/);
    // Somebody can't get a paid order for free by sending an event without a payment.
    await order(a, [p.id], 23000);
    await pay(seen[0].orderId, 0);
    expect((await row(seen[0].orderId)).status).toBe("pending");
  });
});

describe("somebody who types another person's address", () => {
  it("never sees or changes what's on file", async () => {
    const a = await agency();
    const c = await course(a);
    const p = await sell(a, { courseId: c });
    const { id } = await addProspect.orThrow(a.actor, { company: "Real Roofs", contactName: "Rita Real", email: "rita@x.test", phone: "9025550111" } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    const made = await createCustomer(a.actor, { type: "residential", firstName: "Rita", lastName: "Real", email: "rita@x.test", phone: "9025550111" } as never);
    expect(made.ok).toBe(true);
    // Rita already has a place in the course.
    await order(a, [p.id], 23000, { email: "rita@x.test", name: "Rita Real" });
    await pay(seen[0].orderId, 23000);
    mail.sent.length = 0;
    await order(a, [p.id], 23000, { email: "rita@x.test", name: "Mal Ory", phone: "9025550999", company: "Evil Co" });
    await pay(seen[1].orderId, 23000);
    const shown = await page(seen[1].orderId);
    expect(shown.due[0].course).toMatchObject({ url: null, open: true });
    expect(JSON.stringify(shown)).not.toMatch(/Rita|Real Roofs|5550111|invoice/);
    // Her link goes to her address only.
    expect(toBuyers().map((m) => m.to).flat()).toEqual(["rita@x.test", "rita@x.test"]);
    expect(await systemDb().select().from(courseMembers).where(eq(courseMembers.courseId, c))).toHaveLength(1);
    const [who] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id));
    expect(who).toMatchObject({ company: "Real Roofs", contactName: "Rita Real", phone: "9025550111", consentBasis: "express" });
    const cs = await systemDb().select().from(customers).where(eq(customers.organizationId, a.organizationId));
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ firstName: "Rita", companyName: null });
  });

  it("can't put a link or markup in the receipt", async () => {
    const a = await agency();
    const p = await sell(a);
    await order(a, [p.id], 23000, { name: "evil.test <b>Click</b> https://evil.test" });
    await pay(seen[0].orderId, 23000);
    expect(toBuyers()[0].html).toContain("Hi there");
    expect(toBuyers()[0].html + toBuyers()[0].text).not.toMatch(/evil\.test|<b>Click/);
  });

  it("tells the team when a receipt couldn't go out, and still counts the sale", async () => {
    const a = await agency();
    const p = await sell(a, { stock: "1" });
    own.email = false;
    await order(a, [p.id], 23000);
    await pay(seen[0].orderId, 23000);
    expect(await row(seen[0].orderId)).toMatchObject({ status: "paid", problem: expect.stringMatching(/receipt didn't go out/) });
    expect(await page(seen[0].orderId)).toMatchObject({ state: "paid", receipt: false });
    own.email = true;
    await resendOrder(a.actor, seen[0].orderId);
    expect(await row(seen[0].orderId)).toMatchObject({ problem: null });
    expect((await page(seen[0].orderId)).receipt).toBe(true);
    const [n] = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), eq(notifications.type, "outbound.order")));
    expect(n.body).toMatch(/Listing tune-up\. Their receipt/);
  });

  it("can only be sent the receipt again a few times", async () => {
    const a = await agency();
    const p = await sell(a);
    await order(a, [p.id], 23000);
    await expect(resendOrder(a.actor, seen[0].orderId)).rejects.toThrow(/isn't paid/);
    await pay(seen[0].orderId, 23000);
    for (let i = 0; i < 5; i++) await resendOrder(a.actor, seen[0].orderId);
    await expect(resendOrder(a.actor, seen[0].orderId)).rejects.toThrow(/few times/);
    await expect(resendOrder((await agency()).actor, seen[0].orderId)).rejects.toThrow(/not found|couldn't find/i);
  });
});

describe("a buy section on a landing page", () => {
  it("sells what's on sale, with its add-on, and only the agency's own", async () => {
    const [a, b] = [await agency(), await agency()];
    const addon = await sell(a, { name: "Ten review cards", listed: false });
    const p = await sell(a, { addonId: addon.id, addonText: "Hand them to happy customers." });
    const draft = (productId: string) => ({ kind: "page" as const, name: "Offer", slug: "", blocks: [{ id: "hero1", type: "hero" as const, heading: "Get found", sub: "", button: "Buy it", side: "none" as const, image: "", alt: "" }, { id: "sell1", type: "buy" as const, heading: "", body: "", productId }], form: startForm("x"), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
    const g = (await savePage.orThrow(a.actor, draft(p.id) as never)) as { id: string; slug: string };
    await setPageLive.orThrow(a.actor, { id: g.id, live: true });
    const pub = (await publicPage(g.slug))!;
    expect(pub.sells!.products.map((x) => x.id).sort()).toEqual([p.id, addon.id].sort());
    expect(pub.sells!.till.open).toBe(true);
    await order(a, [p.id, addon.id], 46000, { back: `/l/${g.slug}` });
    expect(decodeURIComponent(seen[0].cancelUrl)).toContain(`to=/l/${g.slug}`);
    // Somebody on the agency's own address comes back to that one, where their cart is.
    await startOrder({ shopId: (await shopOf(a)).id, items: [p.id, addon.id].map((id) => ({ id, quantity: 1 })), name: "Cam Cart", email: `cam${rnd()}@x.test`, total: 46000, back: `/l/${g.slug}` }, null, new Date(), "https://go.agency.test");
    expect(seen.at(-1)!.successUrl).toMatch(/^https:\/\/go\.agency\.test\/order\//);
    expect(seen.at(-1)!.cancelUrl).toMatch(/^https:\/\/go\.agency\.test\/order\/[^/]+\/cancel/);
    await setProductLive.orThrow(a.actor, { id: p.id, live: false });
    expect((await publicPage(g.slug))!.sells!.products).toEqual([]);
    await expect(savePage.orThrow(b.actor, draft(p.id) as never)).rejects.toThrow(/not found|couldn't find/i);
  });
});
