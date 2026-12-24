import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { domainEvents, invoices, notifications, outboundActivity, outboundBookings, outboundBookingTypes, outboundMessages, outboundOrders, outboundProspects, payments } from "@/server/db/schema";
import { addProspect, blockTime, bookAndPay, bookForProspect, bookPublic, cancelGroup, guestCancel, guestMove, leaveOrder, listBookings, meetingByToken, meetingsForFeed, moveSlots, orderDetail, orderUrl, outboundReport, publicBookingPage, publicOrder, publicPlaces, publicSlots, saveBookingType, saveProduct, startOrder, sweepOrders } from "@/server/domain/outbound";
import { handleProviderEvent } from "@/server/domain/payments";
import { setPaymentProviderForTests, type OrderCheckoutRequest, type PaymentProvider } from "@/server/integrations/payments";
import { signId } from "@/server/security/signed";
import { createAgency } from "../support/agency";
import { addMember } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string | string[]; subject: string; html: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const seen: OrderCheckoutRequest[] = [];
const state = { broken: false, paid: new Set<string>(), closed: [] as string[] };
const fake: PaymentProvider = {
  name: "stripe",
  isConfigured: () => true,
  createCheckout: async () => { throw new Error("not used"); },
  createOrderCheckout: async (req) => {
    if (state.broken) throw new Error("Stripe is down");
    seen.push(req);
    return { url: `https://checkout.test/${req.orderId}`, ref: `cs_${req.orderId}` };
  },
  cancelOrderCheckout: async (ref) => {
    if (state.paid.has(ref)) throw new Error("This Session is already complete");
    state.closed.push(ref);
  },
  refund: async () => ({ ref: "re_x", status: "pending" }),
  parseWebhook: async () => { throw new Error("not used"); },
};
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  setPaymentProviderForTests(fake);
  mail.sent.length = seen.length = state.closed.length = 0;
  state.paid.clear();
  state.broken = false;
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setPaymentProviderForTests(null);
});

const rnd = () => Math.random().toString(36).slice(2, 9);
type Agency = Awaited<ReturnType<typeof createAgency>>;
const agency = () => createAgency(`Paid ${rnd()}`);
const ALL = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]]));
const BASE = { name: "Strategy session", minutes: 60, stepMinutes: 60, how: "phone", hours: ALL, noticeHours: 1, reminders: [{ minutes: 1440, channel: "email" }], priceCents: 15000, terms: "Cancel a day before and you get it all back." };
const type = (a: Agency, o: Record<string, unknown> = {}) => saveBookingType.orThrow(a.actor, { ...BASE, hostIds: [a.owner.id], ...o } as never);
const window = () => [new Date().toISOString(), new Date(Date.now() + 12 * 86400_000).toISOString()] as const;
const times = (slug: string) => publicSlots(slug, ...window());
const guest = (at: string, o: Record<string, unknown> = {}) => ({ at, timezone: "America/Vancouver", name: "Gail Guest", company: "Gail's Gutters", email: `gail${rnd()}@x.test`, phone: "902-555-0177", textOk: false, ...o });
const TOTAL = 17250;
const start = async (slug: string, g: ReturnType<typeof guest>, total = TOTAL, now?: Date) => (await bookAndPay(slug, g, total, null, now)).url.split("/").pop()!;
const pay = (id: string, amountCents = TOTAL) =>
  handleProviderEvent("stripe", `evt_${rnd()}`, "checkout.session.completed", {}, { kind: "payment.succeeded", eventId: "e", organizationId: null, invoiceId: null, orderId: id, checkoutRef: `cs_${id}`, paymentRef: `pi_${id}`, amountCents, currency: "cad", tipCents: 0, feeCents: null, at: new Date() }, null);
const row = async (id: string) => (await systemDb().select().from(outboundOrders).where(eq(outboundOrders.id, id)))[0];
const held = async (id: string) => (await systemDb().select().from(outboundBookings).where(eq(outboundBookings.id, (await row(id)).bookingId!)))[0];
const token = (id: string) => orderUrl(id).split("/").pop()!;
const to = (email: string) => mail.sent.filter((m) => [m.to].flat().includes(email));
const alerts = (a: Agency) => systemDb().select().from(notifications).where(eq(notifications.organizationId, a.organizationId)).orderBy(notifications.createdAt);
/** As if the hold ran out: nobody paid in time. */
const runOut = async (id: string) => {
  const past = new Date(Date.now() - 60_000);
  await systemDb().update(outboundBookings).set({ heldUntil: past }).where(eq(outboundBookings.id, (await row(id)).bookingId!));
  await systemDb().update(outboundOrders).set({ expiresAt: new Date(Date.now() - 6 * 60_000) }).where(eq(outboundOrders.id, id));
};

describe("a price on a booking page", () => {
  it("is shown with tax, and needs Stripe", async () => {
    const a = await agency();
    const t = await type(a);
    expect((await publicBookingPage(t.slug))!.price).toMatchObject({ itemsCents: 15000, taxCents: 2250, totalCents: TOTAL, currency: "CAD", open: true, terms: BASE.terms });
    await expect(type(a, { priceCents: 49 })).rejects.toThrow();
    await expect(type(a, { priceCents: -5 })).rejects.toThrow();
    setPaymentProviderForTests({ ...fake, isConfigured: () => false });
    expect((await publicBookingPage(t.slug))!.price!.open).toBe(false);
    await expect(type(a, { name: "Another" })).rejects.toThrow(/Connect Stripe/);
    await expect(start(t.slug, guest((await times(t.slug))[0]))).rejects.toThrow(/aren't switched on/);
    expect(await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId))).toHaveLength(0);
  });

  it("can't be stepped around", async () => {
    const a = await agency();
    const t = await type(a);
    const [at] = await times(t.slug);
    await expect(bookPublic(t.slug, guest(at))).rejects.toThrow(/price changed/);
    await expect(start(t.slug, guest(at), 0)).rejects.toThrow(/now \$172\.50/);
    await expect(start(t.slug, guest(at), 100)).rejects.toThrow(/now \$172\.50/);
    await expect(start("nothing-here", guest(at))).rejects.toThrow(/not found/i);
    const free = await type(a, { name: "Free one", priceCents: 0 });
    await expect(start(free.slug, guest(at), 0)).rejects.toThrow(/free now/);
    // None of those tries kept a time or a person.
    expect(await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId))).toHaveLength(0);
    expect(await systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, a.organizationId))).toHaveLength(0);
    expect(seen).toHaveLength(0);
  });

  it("isn't charged twice to somebody who already paid in the shop", async () => {
    const a = await agency();
    const [paid, free] = [await type(a), await type(a, { name: "Kickoff", priceCents: 0 })];
    const product = { name: "Setup", summary: "We set it up.", body: "", imageId: "", imageAlt: "", price: "200", taxable: true, ships: false, stock: "", listed: true, thanks: "", link: "", linkLabel: "", courseId: "", tag: "", addonId: "", addonText: "" };
    await expect(saveProduct.orThrow(a.actor, { ...product, bookingId: paid.id })).rejects.toThrow(/without a price/);
    await saveProduct.orThrow(a.actor, { ...product, bookingId: free.id });
    await expect(type(a, { id: free.id, name: "Kickoff" })).rejects.toThrow(/"Setup"/);
  });
});

describe("paying for a time", () => {
  it("holds it, books it once Stripe says so, and tells everybody once", async () => {
    const a = await agency();
    const t = await type(a);
    const at = (await times(t.slug)).at(-1)!;
    const g = guest(at);
    const id = await start(t.slug, g);
    expect(seen[0]).toMatchObject({ amountCents: TOTAL, buyerEmail: g.email, cancelUrl: expect.stringContaining(encodeURIComponent(`/b/${t.slug}`)) });
    expect(seen[0].description).toMatch(/^Strategy session with Paid/);
    expect(await times(t.slug)).not.toContain(at);
    await expect(start(t.slug, guest(at))).rejects.toThrow(/took that time/);
    // Nothing has happened yet for the team or the guest.
    expect(mail.sent).toHaveLength(0);
    expect((await listBookings(a.actor)).upcoming).toHaveLength(0);
    // A time that's only held isn't a meeting in the reports.
    const inReport = async () => (await outboundReport(a.actor, 30, null)).now.meetings;
    expect(await inReport()).toBe(0);
    expect(await meetingsForFeed(a.owner.id, a.organizationId, new Date(), new Date(Date.now() + 30 * 86400_000))).toHaveLength(0);
    const waiting = await held(id);
    expect(waiting.status).toBe("held");
    expect(await meetingByToken(signId("meeting", waiting.id))).toBeNull();
    await expect(guestMove(signId("meeting", waiting.id), (await times(t.slug))[0])).rejects.toThrow();
    await expect(guestCancel(signId("meeting", waiting.id), "")).rejects.toThrow();
    expect(await publicOrder(token(id))).toMatchObject({ state: "pending", meeting: { url: null } });

    await pay(id);
    await pay(id);
    const [b] = (await listBookings(a.actor)).upcoming;
    expect(b).toMatchObject({ title: "Strategy session", status: "booked", paid: { orderId: id, cents: TOTAL, currency: "CAD" } });
    expect(await inReport()).toBe(1);
    const o = await row(id);
    expect(o).toMatchObject({ status: "paid", number: 1, problem: null });
    expect(await systemDb().select().from(payments).where(eq(payments.organizationId, a.organizationId))).toHaveLength(1);
    expect((await systemDb().select().from(invoices).where(eq(invoices.id, o.invoiceId!)))[0]).toMatchObject({ totalCents: TOTAL, amountPaidCents: TOTAL });
    expect(to(g.email).map((m) => m.subject)).toEqual([expect.stringMatching(/^Your receipt from/), expect.stringMatching(/^Booked: Strategy session/)]);
    expect(to(g.email)[0].text).toMatch(/\/b\/m\//);
    expect(await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.bookingId, b.id), eq(outboundMessages.status, "scheduled")))).toHaveLength(1);
    const told = await alerts(a);
    expect(told.map((n) => n.title)).toEqual(["Gail Guest booked and paid for Strategy session"]);
    expect(told[0].body).toMatch(/\$172\.50, order 1/);
    const events = await systemDb().select({ type: domainEvents.type }).from(domainEvents).where(eq(domainEvents.organizationId, a.organizationId));
    expect(events.filter((e) => ["outbound.booked", "outbound.order_paid"].includes(e.type)).map((e) => e.type).sort()).toEqual(["outbound.booked", "outbound.order_paid"]);
    const log = await systemDb().select({ title: outboundActivity.title }).from(outboundActivity).where(eq(outboundActivity.prospectId, o.prospectId!));
    expect(log.map((x) => x.title)).toEqual(expect.arrayContaining(["Booked Strategy session", "Paid for Strategy session"]));
    const seenByGuest = (await publicOrder(token(id)))!;
    expect(seenByGuest.meeting!.url).toContain("/b/m/");
    expect(await meetingByToken(seenByGuest.meeting!.url!.split("/").pop()!)).toMatchObject({ status: "booked", paid: { total: "$172.50", refunded: null, terms: BASE.terms } });
  });

  it("gives the time back when they press back, and lets them try again", async () => {
    const a = await agency();
    const t = await type(a);
    const [at, other] = await times(t.slug);
    const g = guest(at);
    const first = await start(t.slug, g);
    expect(await leaveOrder(token(first))).toBe(true);
    expect((await held(first)).status).toBe("lapsed");
    expect(await times(t.slug)).toContain(at);
    // Trying again closes the earlier payment page, so the same time is free for them.
    const second = await start(t.slug, g);
    const third = await start(t.slug, g);
    expect(state.closed).toEqual([`cs_${first}`, `cs_${second}`]);
    expect((await held(second)).status).toBe("lapsed");
    await pay(third);
    expect((await held(third)).status).toBe("booked");
    // A try that was paid meanwhile stays, and the next one is another meeting.
    state.paid.add(`cs_${third}`);
    const fourth = await start(t.slug, { ...g, at: other });
    expect((await held(fourth)).status).toBe("held");
    expect((await held(third)).status).toBe("booked");
  });

  it("leaves something they're buying in the shop alone, and the other way round", async () => {
    const a = await agency();
    const t = await type(a);
    const p = await saveProduct.orThrow(a.actor, { name: "Setup", summary: "x", body: "", imageId: "", imageAlt: "", price: "200", taxable: true, ships: false, stock: "", listed: true, thanks: "", link: "", linkLabel: "", courseId: "", bookingId: "", tag: "", addonId: "", addonText: "" });
    const { setProductLive, shopHome } = await import("@/server/domain/outbound");
    await setProductLive.orThrow(a.actor, { id: p.id, live: true });
    const { shop } = await shopHome(a.actor);
    const g = guest((await times(t.slug))[0]);
    const buy = () => startOrder({ shopId: shop.id, items: [{ id: p.id, quantity: 1 }], name: g.name, email: g.email, total: 23000, back: `/shop/${shop.slug}` });
    await buy();
    const id = await start(t.slug, g);
    await buy();
    expect((await held(id)).status).toBe("held");
    expect(state.closed).toHaveLength(1);
    expect(state.closed).not.toContain(`cs_${id}`);
  });

  it("opens the time again by itself when nobody pays, and follows up once", async () => {
    const a = await agency();
    const t = await type(a);
    const [at] = await times(t.slug);
    const id = await start(t.slug, guest(at));
    await runOut(id);
    // Open right away, before the timer has come by.
    expect(await times(t.slug)).toContain(at);
    const next = await start(t.slug, guest(at));
    expect((await held(id)).status).toBe("lapsed");
    await sweepOrders();
    await sweepOrders();
    expect((await row(id)).status).toBe("left");
    expect((await held(next)).status).toBe("held");
    expect(await publicOrder(token(id))).toMatchObject({ state: "left", meeting: { again: `/b/${t.slug}` } });
    const left = await systemDb().select().from(domainEvents).where(and(eq(domainEvents.organizationId, a.organizationId), eq(domainEvents.type, "outbound.order_left")));
    expect(left).toHaveLength(1);
    expect(left[0].payload).toMatchObject({ productIds: [] });
  });

  it("takes a late payment when the time is still free, and says so when it isn't", async () => {
    const a = await agency();
    const t = await type(a);
    const [at, two] = await times(t.slug);
    const late = await start(t.slug, guest(at));
    await runOut(late);
    await sweepOrders();
    await pay(late);
    expect((await held(late)).status).toBe("booked");
    expect((await row(late)).problem).toBeNull();

    const g = guest(two);
    const lost = await start(t.slug, g);
    await runOut(lost);
    const winner = await start(t.slug, guest(two));
    await pay(winner);
    mail.sent.length = 0;
    await pay(lost);
    expect(await row(lost)).toMatchObject({ status: "paid", problem: expect.stringMatching(/given to somebody else/) });
    expect((await held(lost)).status).toBe("lapsed");
    expect(await publicOrder(token(lost))).toMatchObject({ state: "paid", meeting: { url: null } });
    expect(to(g.email).map((m) => m.text)).toEqual([expect.stringMatching(/you don't have a time yet/)]);
    expect((await alerts(a)).at(-1)!.body).toMatch(/Book them another time, or refund them/);
    expect((await orderDetail(a.actor, lost)).meeting).toMatchObject({ status: "lapsed" });
    // The money is in the books either way.
    expect(await systemDb().select().from(payments).where(eq(payments.organizationId, a.organizationId))).toHaveLength(3);
  });

  it("doesn't book it when too little was paid", async () => {
    const a = await agency();
    const t = await type(a);
    const id = await start(t.slug, guest((await times(t.slug))[0]));
    await pay(id, 100);
    expect(await row(id)).toMatchObject({ status: "pending", problem: expect.stringMatching(/less than the price/) });
    expect((await held(id)).status).toBe("held");
    expect(mail.sent.filter((m) => /Booked/.test(m.subject))).toHaveLength(0);
  });

  it("keeps nothing when Stripe can't be reached", async () => {
    const a = await agency();
    const t = await type(a);
    const [at] = await times(t.slug);
    state.broken = true;
    await expect(start(t.slug, guest(at))).rejects.toThrow(/Stripe is down/);
    expect(await systemDb().select().from(outboundOrders).where(eq(outboundOrders.organizationId, a.organizationId))).toHaveLength(0);
    expect(await times(t.slug)).toContain(at);
  });

  it("gives one of two people racing for a time the hold, across pages with the same person", async () => {
    const a = await agency();
    const [one, two] = [await type(a), await type(a, { name: "Audit", priceCents: 9900 })];
    const [at] = await times(one.slug);
    const r = await Promise.allSettled([start(one.slug, guest(at)), start(two.slug, guest(at), 11385), start(one.slug, guest(at))]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const rows = await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId));
    expect(rows.map((b) => b.status)).toEqual(["held"]);
    // Whoever lost is asked for another time, not shown a database error.
    for (const x of r) if (x.status === "rejected") expect(String(x.reason)).toMatch(/took that time/);
  });
});

describe("groups", () => {
  it("counts people who are paying as places, and a late payer only gets one that's left", async () => {
    const a = await agency();
    const t = await type(a, { name: "Workshop", how: "video", place: "https://meet.test/x", seats: 2 });
    const [at] = await times(t.slug);
    const left = async () => (await publicPlaces(t.slug, ...window())).find((x) => x.at === at)?.left ?? 0;
    const first = await start(t.slug, guest(at, { phone: "" }));
    expect(await left()).toBe(1);
    const second = await start(t.slug, guest(at, { phone: "" }));
    expect(await left()).toBe(0);
    await expect(start(t.slug, guest(at, { phone: "" }))).rejects.toThrow(/took that time/);
    await pay(first);
    await runOut(second);
    const third = await start(t.slug, guest(at, { phone: "" }));
    await pay(third);
    await pay(second);
    expect((await row(second)).problem).toMatch(/given to somebody else/);
    expect((await listBookings(a.actor)).upcoming).toHaveLength(2);
    expect((await cancelGroup(a.actor, { id: (await held(first)).id })).people).toBe(2);

    // Somebody on the payment page when it's called off can't pay any more, and doesn't stand in the way.
    const [, later] = await times(t.slug);
    const [x, y] = [await start(t.slug, guest(later, { phone: "" })), await start(t.slug, guest(later, { phone: "" }))];
    await pay(x);
    state.closed.length = 0;
    expect((await cancelGroup(a.actor, { id: (await held(x)).id, close: true })).people).toBe(1);
    expect(state.closed).toEqual([`cs_${y}`]);
    expect((await held(y)).status).toBe("lapsed");
    await pay(y);
    expect((await row(y)).problem).toMatch(/given to somebody else/);
  });
});

describe("after it's booked", () => {
  it("moves for free, and canceling says that no money went back", async () => {
    const a = await agency();
    const t = await type(a);
    const g = guest((await times(t.slug)).at(-1)!);
    const id = await start(t.slug, g);
    await pay(id);
    const m = (await publicOrder(token(id)))!.meeting!.url!.split("/").pop()!;
    // A higher price later doesn't touch what's booked.
    await type(a, { id: t.id, priceCents: 90000, terms: "No refunds." });
    await guestMove(m, (await moveSlots(m, ...window()))[0]);
    expect(await meetingByToken(m)).toMatchObject({ status: "booked", paid: { total: "$172.50", terms: BASE.terms } });
    await guestCancel(m, "Sick");
    expect((await alerts(a)).at(-1)!.body).toMatch(/Sick\. They paid \$172\.50 \(order 1\)\. A refund doesn't go out by itself/);
    expect((await row(id)).status).toBe("paid");
    // Canceled stays canceled, whatever Stripe sends again.
    await pay(id);
    expect((await held(id)).status).toBe("canceled");
  });

  it("isn't charged when the team books it", async () => {
    const a = await agency();
    const t = await type(a);
    const p = await addProspect.orThrow(a.actor, { company: "Rory's Roofing", email: `rory${rnd()}@x.test` });
    await bookForProspect(a.actor, { prospectId: p.id, typeId: t.id, at: (await times(t.slug))[0] });
    expect((await listBookings(a.actor)).upcoming[0]).toMatchObject({ status: "booked", paid: null });
    expect(seen).toHaveLength(0);
  });

  it("can't be blocked while somebody pays, and one agency can't see or settle another's", async () => {
    const [a, b] = [await agency(), await agency()];
    const t = await type(a);
    const [at] = await times(t.slug);
    const id = await start(t.slug, guest(at));
    const block = { startsAt: at, endsAt: new Date(new Date(at).getTime() + 3600_000).toISOString() };
    await expect(blockTime.orThrow(a.actor, block)).rejects.toThrow(/is paying for/);
    await expect(orderDetail(b.actor, id)).rejects.toThrow();
    await runOut(id);
    await blockTime.orThrow(a.actor, block);
    // Paid after all, but the time is blocked now.
    await pay(id);
    expect((await row(id)).problem).toMatch(/given to somebody else/);
  });

  it("survives the booking page or the person being deleted while they pay", async () => {
    const a = await agency();
    const t = await type(a);
    const [one, two] = await times(t.slug);
    const x = await start(t.slug, guest(one));
    const y = await start(t.slug, guest(two));
    await systemDb().delete(outboundProspects).where(eq(outboundProspects.id, (await row(y)).prospectId!));
    await systemDb().delete(outboundBookingTypes).where(eq(outboundBookingTypes.id, t.id));
    await pay(x);
    expect((await held(x)).status).toBe("booked");
    await pay(y);
    expect(await row(y)).toMatchObject({ status: "paid", bookingId: null, problem: expect.stringMatching(/given to somebody else/) });
  });
});

describe("paying for a meeting with several hosts", () => {
  const seats = async (id: string) => (await systemDb().select().from(outboundBookings).where(eq(outboundBookings.withId, (await held(id)).id))).map((s) => s.status);
  const setup = async () => {
    const a = await agency();
    const moe = await addMember(a.actor, "sales", "Moe Rep");
    const t = await type(a, { hostIds: [a.owner.id, moe.actor.userId], together: true });
    const solo = await type(a, { name: "Moe only", hostIds: [moe.actor.userId], priceCents: 0 });
    return { a, moe, t, solo, at: (await times(t.slug))[3] };
  };

  it("holds everybody's time, then takes it", async () => {
    const { a, t, solo, at } = await setup();
    const id = await start(t.slug, guest(at));
    expect(await seats(id)).toEqual(["held"]);
    expect(await times(solo.slug)).not.toContain(at);
    await pay(id);
    expect(await seats(id)).toEqual(["blocked"]);
    expect(await times(solo.slug)).not.toContain(at);
    expect((await alerts(a)).filter((n) => /booked and paid/.test(n.title))).toHaveLength(2);
  });

  it("gives it back when they leave, and a late payment only counts while all of them are still free", async () => {
    const { t, solo, at } = await setup();
    const id = await start(t.slug, guest(at));
    await runOut(id);
    await sweepOrders();
    expect(await seats(id)).toEqual(["lapsed"]);
    await bookPublic(solo.slug, guest(at));
    await pay(id);
    expect((await held(id)).status).toBe("lapsed");
    expect((await row(id)).problem).toMatch(/given to somebody else/);

    const later = (await times(t.slug))[5];
    const two = await start(t.slug, guest(later));
    await runOut(two);
    await sweepOrders();
    await pay(two);
    expect([(await held(two)).status, ...(await seats(two))]).toEqual(["booked", "blocked"]);
  });
});
