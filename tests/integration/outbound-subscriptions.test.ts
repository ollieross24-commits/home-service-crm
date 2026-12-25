import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { courseMembers, domainEvents, invoices, notifications, outboundOrders, outboundSubscriptions, payments } from "@/server/db/schema";
import { trialBalance } from "@/server/domain/accounting";
import { newCourseLink, saveCourse, setCourseLive } from "@/server/domain/courses";
import { endedPlace, learnerCourse } from "@/server/domain/courses/learn";
import { buyerCardChanged, buyerCardPage, buyerStop, checkSubscription, listOrders, listSubscriptions, orderDetail, orderUrl, publicOrder, publicProduct, saveCoupon, saveProduct, setProductLive, shopHome, startOrder, stopSubscription, syncDue, type OrderInput, type ProductInput } from "@/server/domain/outbound";
import { handleProviderEvent } from "@/server/domain/payments";
import { setPaymentProviderForTests, type OrderCheckoutRequest, type PaymentProvider, type SubscriptionState } from "@/server/integrations/payments";
import { newLesson, newSection } from "@/lib/courses";
import { laterSum, laterWords, productProblem, readCart, repeatWords, type OrderLine } from "@/lib/shop";
import { triggerMatches } from "@/lib/outbound-workflows";
import { createAgency } from "../support/agency";

const mail = vi.hoisted(() => ({ sent: [] as { to: string | string[]; subject: string; html: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

/** A stand-in for Stripe: subscriptions by id, and what was asked of it. */
const subs = new Map<string, SubscriptionState>();
const seen: OrderCheckoutRequest[] = [];
const asked: string[] = [];
let down = false;
let newCard = false;
const fake: PaymentProvider = {
  name: "stripe",
  isConfigured: () => true,
  createCheckout: async () => { throw new Error("not used"); },
  createOrderCheckout: async (req) => (seen.push(req), { url: `https://checkout.test/${req.orderId}`, ref: `cs_${req.orderId}` }),
  cancelOrderCheckout: async () => {},
  readSubscription: async (ref) => {
    if (down) throw new Error("Stripe is down");
    return structuredClone(subs.get(ref) ?? null);
  },
  stopSubscription: async (ref, how) => {
    if (down) throw new Error("Stripe is down");
    asked.push(`${how} ${ref}`);
    const s = subs.get(ref)!;
    if (how === "now") Object.assign(s, { status: "ended", endedAt: new Date(), stopping: false });
    else s.stopping = how === "end";
  },
  changeCardPage: async (customer, o) => (asked.push(`card ${customer} ${o.done}`), "https://billing.test/card"),
  useNewCard: async (ref) => {
    if (!newCard) return false;
    newCard = false;
    const s = subs.get(ref)!;
    if (s.openRef) bill(ref, s.openRef);
    return true;
  },
  refund: async () => ({ ref: "re_x", status: "pending" }),
  parseWebhook: async () => { throw new Error("not used"); },
};
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  setPaymentProviderForTests(fake);
  mail.sent.length = seen.length = asked.length = 0;
  subs.clear();
  down = newCard = false;
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setPaymentProviderForTests(null);
});

const DAY = 86400_000;
const rnd = () => Math.random().toString(36).slice(2, 10);
type Agency = Awaited<ReturnType<typeof createAgency>>;
const agency = () => createAgency(`Repeat ${rnd()}`);
const PRODUCT: ProductInput = { name: "Review care", summary: "We answer every review.", body: "", imageId: "", imageAlt: "", price: "100", every: "month", payments: "", taxable: true, ships: false, stock: "", listed: true, thanks: "", link: "https://files.test/secret", linkLabel: "", courseId: "", bookingId: "", tag: "", addonId: "", addonText: "" };
const sell = async (a: Agency, o: Partial<ProductInput> = {}) => {
  const p = await saveProduct.orThrow(a.actor, { ...PRODUCT, ...o });
  await setProductLive.orThrow(a.actor, { id: p.id, live: true });
  return p;
};
const order = async (a: Agency, ids: string[], total: number, later: number, o: Partial<OrderInput> = {}) => {
  const { shop } = await shopHome(a.actor);
  await startOrder({ shopId: shop.id, items: ids.map((id) => ({ id, quantity: 1 })), name: "Bea Buyer", email: `bea${rnd()}@x.test`, total, later, back: `/shop/${shop.slug}/cart`, ...o });
  return seen.at(-1)!;
};
/** Stripe charges the card once more. */
function bill(ref: string, billRef = `in_${rnd()}`, amountCents?: number) {
  const s = subs.get(ref)!;
  s.paid.push({ ref: billRef, amountCents: amountCents ?? s.paid.at(-1)!.amountCents, currency: "cad", paymentRef: `pi_${rnd()}`, at: new Date() });
  Object.assign(s, { status: "active", openRef: null, periodEnd: new Date((s.periodEnd ?? new Date()).getTime() + 30 * DAY) });
  return billRef;
}
const begin = (req: OrderCheckoutRequest, o: Partial<SubscriptionState> = {}) => {
  const ref = `sub_${rnd()}`;
  subs.set(ref, { ref, customerRef: `cus_${ref}`, orderId: req.orderId, status: "active", stopping: false, periodEnd: new Date(Date.now() + 30 * DAY), endedAt: null, paid: [{ ref: `in_${rnd()}`, amountCents: req.amountCents, currency: "cad", paymentRef: req.amountCents ? `pi_${rnd()}` : null, at: new Date() }], openRef: null, ...o });
  return ref;
};
const done = (req: OrderCheckoutRequest, subscriptionRef: string | null, o: { account?: string | null } = {}) =>
  handleProviderEvent("stripe", `evt_${rnd()}`, "checkout.session.completed", {}, { kind: "payment.succeeded", eventId: "e", organizationId: null, invoiceId: null, orderId: req.orderId, subscriptionRef, checkoutRef: `cs_${req.orderId}`, paymentRef: `cs_${req.orderId}`, amountCents: req.amountCents, currency: "cad", tipCents: 0, feeCents: null, at: new Date() }, o.account ?? null);
const nudge = (subscriptionRef: string, account: string | null = null) => handleProviderEvent("stripe", `evt_${rnd()}`, "invoice.paid", {}, { kind: "subscription.changed", eventId: "e", subscriptionRef }, account);
/** Somebody subscribed and paid the first time. */
const subscribed = async (a: Agency, o: Partial<ProductInput> = {}, per = 11500) => {
  const p = await sell(a, o);
  const req = await order(a, [p.id], per, per);
  const ref = begin(req);
  await done(req, ref);
  mail.sent.length = 0;
  return { p, req, ref, id: req.orderId, token: orderUrl(req.orderId).split("/").pop()! };
};
const row = async (ref: string) => (await systemDb().select().from(outboundSubscriptions).where(eq(outboundSubscriptions.providerRef, ref)))[0];
const ordersOf = async (a: Agency) => systemDb().select().from(outboundOrders).where(eq(outboundOrders.organizationId, a.organizationId)).orderBy(asc(outboundOrders.number));
const toBuyer = () => mail.sent.filter((m) => [m.to].flat().every((x) => x.endsWith("@x.test")));
const alerts = async (a: Agency) => (await systemDb().select().from(notifications).where(eq(notifications.organizationId, a.organizationId)).orderBy(asc(notifications.createdAt))).map((n) => n.title);
const events = async (a: Agency) => (await systemDb().select().from(domainEvents).where(eq(domainEvents.organizationId, a.organizationId))).map((e) => e.type);
const age = (ref: string, hours: number) => systemDb().update(outboundSubscriptions).set({ checkedAt: new Date(Date.now() - hours * 3600_000) }).where(eq(outboundSubscriptions.providerRef, ref));

describe("prices that repeat", () => {
  const line = (o: Partial<OrderLine> = {}): OrderLine => ({ productId: "a", name: "x", unitCents: 10000, quantity: 1, taxBps: 1500, every: "month", payments: null, ...o });
  it("says what's charged later, without the one-time things or the code", () => {
    expect(laterSum([line({ every: undefined })])).toBeNull();
    expect(laterSum([line({ every: undefined, productId: "b" }), line()])).toMatchObject({ totalCents: 11500, every: "month", payments: null });
    expect(repeatWords({ every: "month", payments: 6 })).toBe("a month, 6 payments");
    expect(laterWords({ totalCents: 11500, every: "month", payments: null }, "CAD")).toMatch(/^Then \$115\.00 every month until you stop/);
    expect(laterWords({ totalCents: 11500, every: "month", payments: 6 }, "CAD")).toBe("Then 5 more payments of $115.00, one a month.");
    expect(laterWords({ totalCents: 11500, every: "year", payments: 2 }, "CAD")).toBe("Then one more payment of $115.00 in a year.");
  });
  it("keeps one of each in the cart, and nothing that's sent by mail", () => {
    expect(readCart('[{"id":"a","quantity":5,"repeats":true},{"id":"b","quantity":2,"repeats":"yes"}]')).toEqual([{ id: "a", quantity: 1, repeats: true }, { id: "b", quantity: 2 }]);
    expect(productProblem({ name: "A", priceCents: 500, summary: "x", body: "", every: "month", ships: true })).toMatch(/send/);
    expect(triggerMatches({ type: "sub_ended", value: "p1", rules: [] }, "outbound.subscription_ended", { productIds: ["p1"] })).toBe(true);
  });
  it("saves a price that repeats, and drops the number of payments when it doesn't", async () => {
    const a = await agency();
    await expect(sell(a, { ships: true })).rejects.toThrow(/can't be paid every month/);
    await expect(sell(a, { payments: "1" })).rejects.toThrow(/2 or more/);
    await expect(sell(a, { payments: "61" })).rejects.toThrow(/60 or fewer/);
    const once = await sell(a, { every: "", payments: "6" });
    const { shop } = await shopHome(a.actor);
    expect((await publicProduct(shop.slug, once.slug))!.product).toMatchObject({ every: null, payments: null });
  });
});

describe("starting one", () => {
  it("charges today's part, and the repeating part after that", async () => {
    const a = await agency();
    const setup = await sell(a, { name: "Setup", price: "50", every: "" });
    const p = await sell(a, { payments: "6" });
    const req = await order(a, [setup.id, p.id], 17250, 11500);
    expect(req).toMatchObject({ amountCents: 17250, repeat: { every: "month", cents: 11500, name: "Review care (6 payments)" } });
    const ref = begin(req);
    await done(req, ref);
    const [o] = await ordersOf(a);
    expect(o).toMatchObject({ status: "paid", number: 1, renewal: false, totalCents: 17250, problem: null });
    expect(await row(ref)).toMatchObject({ orderId: o.id, status: "active", paidCount: 1, payments: 6, totalCents: 11500, itemsCents: 10000, stopping: false });
    const page = (await publicOrder(orderUrl(o.id).split("/").pop()!))!;
    expect(page.plan).toMatchObject({ state: "active", paidCount: 1, payments: 6 });
    expect(page.due[0].link!.url).toBe("https://files.test/secret");
    expect(toBuyer()).toHaveLength(1);
    expect(toBuyer()[0].text).toMatch(/1 of 6 payments/);
    const [pay] = await systemDb().select().from(payments).where(eq(payments.organizationId, a.organizationId));
    expect(pay).toMatchObject({ amountCents: 17250, providerRef: subs.get(ref)!.paid[0].paymentRef });
    // The same message again does nothing.
    await done(req, ref);
    await nudge(ref);
    expect(await ordersOf(a)).toHaveLength(1);
  });

  it("won't take two at once, more than one of it, or a later price nobody agreed to", async () => {
    const a = await agency();
    const [p, q] = [await sell(a), await sell(a, { name: "Other", every: "year" })];
    await expect(order(a, [p.id, q.id], 23000, 11500)).rejects.toThrow(/one monthly or yearly/);
    await expect(order(a, [p.id], 11500, 0)).rejects.toThrow(/\$115\.00 today, then \$115\.00 a month/);
    await expect(order(a, [p.id], 11500, 11400)).rejects.toThrow(/price changed/);
    expect(seen).toHaveLength(0);
    const { shop } = await shopHome(a.actor);
    await startOrder({ shopId: shop.id, items: [{ id: p.id, quantity: 9 }], name: "Bea Buyer", email: "nine@x.test", total: 11500, later: 11500, back: `/shop/${shop.slug}/cart` });
    expect(seen[0].amountCents).toBe(11500);
  });

  it("takes a code off the first payment only, even all of it", async () => {
    const a = await agency();
    const p = await sell(a);
    await saveCoupon.orThrow(a.actor, { code: "FREE", kind: "percent", value: "100", productId: "", maxUses: "", endsOn: "" });
    const req = await order(a, [p.id], 0, 11500, { coupon: "free" });
    expect(req).toMatchObject({ amountCents: 0, repeat: { cents: 11500 } });
    // Nothing is handed over until Stripe has a card.
    expect((await ordersOf(a))[0].status).toBe("pending");
    const ref = begin(req);
    await done(req, ref);
    expect((await ordersOf(a))[0]).toMatchObject({ status: "paid", totalCents: 0, invoiceId: null });
    bill(ref, undefined, 11500);
    await nudge(ref);
    expect((await ordersOf(a)).map((o) => [o.number, o.renewal, o.totalCents])).toEqual([[1, false, 0], [2, true, 11500]]);
    expect(await row(ref)).toMatchObject({ paidCount: 2 });
  });

  it("only believes Stripe itself about which subscription belongs to an order", async () => {
    const a = await agency();
    const p = await sell(a);
    const req = await order(a, [p.id], 11500, 11500);
    const theirs = begin({ ...req, orderId: crypto.randomUUID() });
    await done(req, theirs);
    expect((await ordersOf(a))[0].status).toBe("pending");
    await done(req, begin(req), { account: "acct_evil" });
    expect((await ordersOf(a))[0].status).toBe("pending");
    // Paid once, without a subscription behind it: a person has to look.
    await done(req, null);
    expect((await ordersOf(a))[0]).toMatchObject({ status: "pending", problem: expect.stringMatching(/one time only/) });
    // Stripe can't be read: the message fails, so Stripe sends it again.
    const ref = begin(req);
    down = true;
    await expect(done(req, ref)).rejects.toThrow();
    down = false;
    await done(req, ref);
    expect((await ordersOf(a))[0].status).toBe("paid");
  });

  it("says so when the same person subscribes twice", async () => {
    const a = await agency();
    const p = await sell(a);
    for (let i = 0; i < 2; i++) {
      const req = await order(a, [p.id], 11500, 11500, { email: "twice@x.test" });
      await done(req, begin(req));
    }
    expect((await ordersOf(a)).map((o) => o.problem)).toEqual([null, expect.stringMatching(/already paying/)]);
  });
});

describe("the payments after that", () => {
  it("each make an order, an invoice and a receipt, once", async () => {
    const a = await agency();
    const { ref, id } = await subscribed(a);
    bill(ref);
    await Promise.all([nudge(ref), nudge(ref), nudge(ref)]);
    const [, second] = await ordersOf(a);
    expect(await ordersOf(a)).toHaveLength(2);
    expect(second).toMatchObject({ number: 2, renewal: true, status: "paid", totalCents: 11500, taxCents: 1500, problem: null });
    const [inv] = await systemDb().select().from(invoices).where(eq(invoices.id, second.invoiceId!));
    expect(inv).toMatchObject({ status: "paid", totalCents: 11500, amountPaidCents: 11500 });
    expect(toBuyer().map((m) => m.subject)).toEqual([expect.stringMatching(/^Your payment to/)]);
    expect(toBuyer()[0].text).toContain(orderUrl(id));
    expect(toBuyer()[0].text).toMatch(/every month after that until you stop/);
    expect((await trialBalance(a.actor)).balanced).toBe(true);
    // It isn't somebody buying something, so nothing that starts on a sale starts again.
    expect((await events(a)).filter((t) => t === "outbound.order_paid")).toHaveLength(1);
    expect((await shopHome(a.actor)).products[0].sold).toBe(1);
    expect((await listOrders(a.actor)).stats).toMatchObject({ paid: 2, soldCents: 20000 });
    const d = await orderDetail(a.actor, second.id);
    expect(d.url).toBe(orderUrl(id));
    expect((await listSubscriptions(a.actor)).stats).toMatchObject({ monthlyCents: 10000, running: 1, late: 0 });
  });

  it("are found by the timer when Stripe's message never comes", async () => {
    const a = await agency();
    const { ref } = await subscribed(a);
    bill(ref);
    bill(ref);
    await syncDue();
    expect(await ordersOf(a)).toHaveLength(1);
    await age(ref, 25);
    down = true;
    await syncDue();
    expect(await ordersOf(a)).toHaveLength(1);
    down = false;
    await age(ref, 25);
    await syncDue();
    expect(await ordersOf(a)).toHaveLength(3);
    expect(await row(ref)).toMatchObject({ paidCount: 3 });
  });

  it("stop after the number that was agreed, and one too many is flagged", async () => {
    const a = await agency();
    const { ref, token } = await subscribed(a, { payments: "3" });
    bill(ref);
    await nudge(ref);
    expect(asked).toEqual([]);
    bill(ref);
    await nudge(ref);
    expect(asked).toEqual([`end ${ref}`]);
    expect(toBuyer().at(-1)!.text).toMatch(/last of 3 payments/);
    expect((await publicOrder(token))!.plan!.state).toBe("paid_off");
    subs.get(ref)!.status = "ended";
    await nudge(ref);
    // Paid off isn't the same as stopped: they keep what they bought, and nobody hears that it ended.
    expect((await publicOrder(token))!.due).toHaveLength(1);
    expect(await events(a)).not.toContain("outbound.subscription_ended");
    bill(ref);
    await nudge(ref);
    expect((await ordersOf(a)).at(-1)!.problem).toMatch(/They agreed to 3 payments/);
  });

  it("are written down as they were when somebody changed the price in Stripe", async () => {
    const a = await agency();
    const { ref } = await subscribed(a);
    bill(ref, undefined, 9000);
    await nudge(ref);
    expect((await ordersOf(a)).at(-1)).toMatchObject({ totalCents: 9000, taxCents: 0, problem: expect.stringMatching(/\$90\.00 instead of \$115\.00/) });
  });

  it("don't listen to another Stripe account or an unknown subscription", async () => {
    const a = await agency();
    const { ref } = await subscribed(a);
    bill(ref);
    await nudge(ref, "acct_evil");
    await nudge("sub_unknown");
    expect(await ordersOf(a)).toHaveLength(1);
  });
});

describe("a payment that fails", () => {
  const fail = (ref: string) => Object.assign(subs.get(ref)!, { status: "late", openRef: `in_open_${ref}` });
  it("is told once, and a new card puts it right", async () => {
    const a = await agency();
    const { ref, token } = await subscribed(a);
    const until = (await row(ref)).paidUntil;
    fail(ref);
    await nudge(ref);
    await nudge(ref);
    expect(toBuyer().map((m) => m.subject)).toEqual(["Your payment didn't go through"]);
    expect((await alerts(a)).filter((t) => /didn't go through/.test(t))).toHaveLength(1);
    expect((await events(a)).filter((t) => t === "outbound.payment_late")).toHaveLength(1);
    const page = (await publicOrder(token))!;
    expect(page.plan).toMatchObject({ state: "late", paidUntil: until });
    expect(page.due).toHaveLength(1);
    expect((await listSubscriptions(a.actor)).stats.late).toBe(1);

    expect((await buyerCardPage(token)).url).toBe("https://billing.test/card");
    expect(asked[0]).toBe(`card cus_${ref} ${orderUrl((await row(ref)).orderId)}/card`);
    newCard = true;
    await buyerCardChanged(token);
    expect(await row(ref)).toMatchObject({ status: "active", paidCount: 2 });
    expect(await ordersOf(a)).toHaveLength(2);
  });

  it("ends it when Stripe gives up, and closes the course it paid for", async () => {
    const a = await agency();
    const { id: courseId } = await saveCourse.orThrow(a.actor, { title: "Members", summary: "", coverId: "", sections: [{ ...newSection(rnd()), title: "One", lessons: [{ ...newLesson("text"), title: "First", body: "Read this" }] }], open: false, forClients: false, inOrder: false, passPercent: 80, certificate: false, talk: false, tag: "" } as never);
    await setCourseLive.orThrow(a.actor, { id: courseId, live: true });
    const p = await sell(a, { courseId });
    const email = `m${rnd()}@x.test`;
    const join = async () => {
      const req = await order(a, [p.id], 11500, 11500, { email });
      const ref = begin(req);
      await done(req, ref);
      return { ref, token: orderUrl(req.orderId).split("/").pop()! };
    };
    const one = await join();
    const place = (await publicOrder(one.token))!.due[0].course!.url!.split("/").pop()!;
    expect(await learnerCourse(place)).toBeTruthy();
    mail.sent.length = 0;
    fail(one.ref);
    await nudge(one.ref);
    expect(await learnerCourse(place)).toBeTruthy();
    Object.assign(subs.get(one.ref)!, { status: "ended", endedAt: new Date(), openRef: null });
    await nudge(one.ref);
    expect(await learnerCourse(place)).toBeNull();
    expect(await endedPlace(place)).toMatchObject({ title: "Members" });
    expect(await endedPlace(`${place}x`)).toBeNull();
    const [m] = await systemDb().select().from(courseMembers).where(eq(courseMembers.courseId, courseId));
    await expect(newCourseLink.orThrow(a.actor, { id: m.id })).rejects.toThrow(/place has ended/);
    const page = (await publicOrder(one.token))!;
    expect(page).toMatchObject({ due: [], plan: { state: "ended" } });
    expect(JSON.stringify(page)).not.toContain("files.test");
    expect(toBuyer().map((x) => x.subject)).toEqual(["Your payment didn't go through", "Review care has stopped"]);
    expect(await events(a)).toContain("outbound.subscription_ended");

    // They come back, and find what they did. A second one running keeps it open when one of the two ends.
    const two = await join();
    expect(await learnerCourse(place)).toBeTruthy();
    const three = await join();
    subs.get(two.ref)!.status = "ended";
    await nudge(two.ref);
    expect(await learnerCourse(place)).toBeTruthy();
    subs.get(three.ref)!.status = "ended";
    await nudge(three.ref);
    expect(await learnerCourse(place)).toBeNull();
  });
});

describe("stopping", () => {
  it("is up to the buyer, runs until the end of what's paid, and can be taken back", async () => {
    const a = await agency();
    const { ref, token } = await subscribed(a);
    await buyerStop(token, true);
    expect(asked).toEqual([`end ${ref}`]);
    expect((await publicOrder(token))!.plan!.state).toBe("stopping");
    expect((await publicOrder(token))!.due).toHaveLength(1);
    expect(toBuyer().map((m) => m.subject)).toEqual(["You've stopped Review care"]);
    expect(await alerts(a)).toContain("Bea Buyer stopped Review care");
    expect((await listSubscriptions(a.actor)).stats).toMatchObject({ monthlyCents: 0, running: 0 });
    await buyerStop(token, true);
    expect(toBuyer()).toHaveLength(1);
    await buyerStop(token, false);
    expect(await row(ref)).toMatchObject({ stopping: false, status: "active" });
    await expect(buyerStop("not-a-token", true)).rejects.toThrow();
  });

  it("says nothing was changed when Stripe can't be reached", async () => {
    const a = await agency();
    const { ref, token } = await subscribed(a);
    down = true;
    await expect(buyerStop(token, true)).rejects.toThrow();
    expect(await row(ref)).toMatchObject({ stopping: false, status: "active" });
    expect(toBuyer()).toHaveLength(0);
  });

  it("isn't for a price in parts, and is right away when nothing is paid for", async () => {
    const a = await agency();
    const parts = await subscribed(a, { payments: "4" });
    await expect(buyerStop(parts.token, true)).rejects.toThrow(/4 payments/);
    const { ref, token } = await subscribed(a);
    Object.assign(subs.get(ref)!, { status: "late", openRef: "in_open_x" });
    await nudge(ref);
    mail.sent.length = 0;
    await buyerStop(token, true);
    expect(asked).toEqual([`now ${ref}`]);
    // One email, and not the one about payments that failed.
    expect(toBuyer().map((m) => m.subject)).toEqual(["You've stopped Review care"]);
    await expect(buyerCardPage(token)).rejects.toThrow(/already ended/);
  });

  it("can be done by the team, not by somebody who can only look or another business", async () => {
    const a = await agency();
    const b = await agency();
    const { ref } = await subscribed(a);
    const { id } = await row(ref);
    const looks = { ...a.actor, permissions: ["leads.view"] as typeof a.actor.permissions };
    expect((await listSubscriptions(looks)).rows).toHaveLength(1);
    await expect(stopSubscription(looks, { id, how: "now" })).rejects.toThrow();
    await expect(checkSubscription(looks, id)).rejects.toThrow();
    await expect(stopSubscription(b.actor, { id, how: "now" })).rejects.toThrow(/not found|Subscription/i);
    await expect(checkSubscription(b.actor, id)).rejects.toThrow();
    expect((await listSubscriptions(b.actor)).rows).toHaveLength(0);
    expect(asked).toEqual([]);
    await stopSubscription(a.actor, { id, how: "now" });
    expect(await row(ref)).toMatchObject({ status: "ended" });
    expect(toBuyer().map((m) => m.subject)).toEqual(["You've stopped Review care"]);
    await expect(stopSubscription(a.actor, { id, how: "keep" })).rejects.toThrow(/already ended/);
  });
});

it("changes nothing when Stripe never heard of it, and keeps the business while people pay", async () => {
  const a = await agency();
  const { ref } = await subscribed(a);
  const { id } = await row(ref);
  subs.delete(ref);
  await expect(checkSubscription(a.actor, id)).rejects.toThrow(/same Stripe account/);
  await age(ref, 25);
  await syncDue();
  expect(await row(ref)).toMatchObject({ status: "active", endedAt: null });

  const { organizations } = await import("@/server/db/schema");
  const { deleteBusiness } = await import("@/server/domain/account");
  const [o] = await systemDb().update(organizations).set({ billingStatus: "comped" }).where(eq(organizations.id, a.organizationId)).returning();
  await expect(deleteBusiness(a.actor, o.name)).rejects.toThrow(/Somebody still pays/);
});

it("reminds people of a yearly payment once, well before it", async () => {
  const a = await agency();
  const { ref } = await subscribed(a, { every: "year" });
  const due = async (days: number) => {
    subs.get(ref)!.periodEnd = new Date(Date.now() + days * DAY);
    await nudge(ref);
    await syncDue();
  };
  await due(80);
  expect(toBuyer()).toHaveLength(0);
  await due(44);
  await syncDue();
  expect(toBuyer().map((m) => m.subject)).toEqual([expect.stringMatching(/^Review care renews on /)]);
  expect(toBuyer()[0].text).toMatch(/\$115\.00 is charged to your card then\..*stop it on your order page/);
  await systemDb().delete(outboundSubscriptions).where(and(eq(outboundSubscriptions.providerRef, ref)));
});
