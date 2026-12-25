import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, domainEvents, invoices, notifications, organizations, outboundActivity, outboundOrders, outboundPayRequests, outboundProspects } from "@/server/db/schema";
import { trialBalance } from "@/server/domain/accounting";
import { addProspect, askToPay, cancelPayRequest, leaveOrder, listPayRequests, mergeProspects, messageProspect, orderUrl, prospectDetail, publicOrder, sendPayRequest, setConsent, sweepOrders } from "@/server/domain/outbound";
import { payRequest, payRequestOpened, publicPayRequest } from "@/server/domain/outbound/pay-requests";
import { handleProviderEvent } from "@/server/domain/payments";
import { setPaymentProviderForTests, type OrderCheckoutRequest, type PaymentProvider } from "@/server/integrations/payments";
import { BACK } from "@/lib/shop";
import { addMember, createOrgWithOwner } from "../support/factories";
import { createAgency } from "../support/agency";

const mail = vi.hoisted(() => ({ sent: [] as { to: string | string[]; subject: string; html: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const seen: OrderCheckoutRequest[] = [];
const closed: string[] = [];
const stuck = new Set<string>();
let broken = false;
const fake: PaymentProvider = {
  name: "stripe",
  isConfigured: () => true,
  createCheckout: async () => { throw new Error("not used"); },
  createOrderCheckout: async (req) => {
    if (broken) throw new Error("Stripe is down");
    seen.push(req);
    return { url: `https://checkout.test/${req.orderId}`, ref: `cs_${req.orderId}` };
  },
  cancelOrderCheckout: async (ref) => {
    if (stuck.has(ref)) throw new Error("This Session is already complete");
    closed.push(ref);
  },
  refund: async () => ({ ref: "re_x", status: "pending" }),
  parseWebhook: async () => { throw new Error("not used"); },
};
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  setPaymentProviderForTests(fake);
  mail.sent.length = seen.length = closed.length = 0;
  stuck.clear();
  broken = false;
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setPaymentProviderForTests(null);
});

const rnd = () => Math.random().toString(36).slice(2, 9);
type Agency = Awaited<ReturnType<typeof createAgency>>;
const last = <T>(xs: T[]) => xs[xs.length - 1];
async function start(o: { email?: string; contactName?: string; amount?: string; taxable?: boolean; note?: string } = {}) {
  const a = await createAgency(`Pay ${rnd()}`);
  await systemDb().update(organizations).set({ email: "us@agency.test", addressLine1: "1 Main St", city: "Summerside", province: "PE", postalCode: "C1N 1A1" }).where(eq(organizations.id, a.organizationId));
  const email = o.email ?? `ann${rnd()}@x.test`;
  const p = { ...(await addProspect.orThrow(a.actor, { company: "Acme Roofing", contactName: o.contactName ?? "Ann Lee", phone: "", email })), email };
  const r = await askToPay.orThrow(a.actor, { prospectId: p.id, what: "Website deposit", amount: o.amount ?? "500", taxable: o.taxable ?? true, note: o.note ?? "" });
  return { ...a, p, r, token: last(r.url.split("/")) };
}
const paid = (orderId: string, amountCents = 57500, account: string | null = null) =>
  handleProviderEvent("stripe", `evt_${rnd()}`, "checkout.session.completed", {}, { kind: "payment.succeeded", eventId: "e", organizationId: null, invoiceId: null, orderId, checkoutRef: `cs_${orderId}`, paymentRef: `pi_${orderId}`, amountCents, currency: "cad", tipCents: 0, feeCents: null, at: new Date() }, account);
const orderOf = async (id: string) => (await systemDb().select().from(outboundOrders).where(eq(outboundOrders.id, id)))[0];
const requestOf = async (id: string) => (await systemDb().select().from(outboundPayRequests).where(eq(outboundPayRequests.id, id)))[0];
const events = async (a: Pick<Agency, "organizationId">, type: string) => systemDb().select().from(domainEvents).where(and(eq(domainEvents.organizationId, a.organizationId), eq(domainEvents.type, type)));
const begin = async (token: string, who?: { name?: string; email?: string }, now?: Date) => {
  const { url } = await payRequest(token, who, now);
  return last(url.split("/"));
};

describe("asking for a payment", () => {
  it("is paid once, with an invoice, a receipt and balanced books", async () => {
    const s = await start({ note: "Half now, half when it's live." });
    expect(await publicPayRequest(s.token)).toMatchObject({ state: "open", what: "Website deposit", note: "Half now, half when it's live.", amountCents: 50000, taxCents: 7500, totalCents: 57500, needs: { name: false, email: false }, canPay: true });
    const id = await begin(s.token);
    expect(seen[0]).toMatchObject({ amountCents: 57500, buyerEmail: s.p.email, description: "Website deposit" });
    // Stripe's back button leads back to the request, and nowhere else.
    const back = new URL(seen[0].cancelUrl).searchParams.get("to")!;
    expect(back).toBe(new URL(s.r.url).pathname);
    expect(BACK.test(back)).toBe(true);
    // Nothing is an invoice before it's paid.
    expect(await systemDb().select().from(invoices).where(eq(invoices.organizationId, s.organizationId))).toHaveLength(0);
    await paid(id);
    await paid(id);
    const o = await orderOf(id);
    expect(o).toMatchObject({ status: "paid", requestId: s.r.id, prospectId: s.p.id, problem: null, totalCents: 57500, taxCents: 7500 });
    expect((await requestOf(s.r.id)).status).toBe("paid");
    const inv = await systemDb().select().from(invoices).where(eq(invoices.organizationId, s.organizationId));
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ status: "paid", totalCents: 57500, amountPaidCents: 57500 });
    expect((await trialBalance(s.actor)).balanced).toBe(true);
    const mine = mail.sent.filter((m) => [m.to].flat().includes(s.p.email));
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toMatch(/^Your receipt from/);
    expect(mine[0].text).toContain("$575.00");
    expect(await publicPayRequest(s.token)).toMatchObject({ state: "paid" });
    expect(await publicOrder(last(orderUrl(id).split("/")))).toMatchObject({ state: "paid", asked: { again: null }, due: [] });
    // Whoever pays may be written to, and workflows hear about it.
    expect((await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, s.p.id)))[0].consentBasis).toBe("customer");
    expect((await events(s, "outbound.order_paid")).map((e) => e.payload)).toEqual([expect.objectContaining({ prospectId: s.p.id, productIds: [] })]);
    expect((await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId))).some((n) => n.title === "Ann Lee paid $575.00")).toBe(true);
    await expect(payRequest(s.token)).rejects.toThrow(/already paid/);
    await expect(cancelPayRequest(s.actor, s.r.id)).rejects.toThrow(/already paid it/);
    const { rows, open } = await listPayRequests(s.actor);
    expect(open).toEqual({ n: 0, cents: 0 });
    expect(rows[0]).toMatchObject({ status: "paid", order: { id, number: o.number } });
    expect((await prospectDetail(s.actor, s.p.id)).payRequests.rows[0].order?.id).toBe(id);
  });

  it("closes the page from the last try, so nobody pays twice", async () => {
    const s = await start();
    const one = await begin(s.token);
    const two = await begin(s.token);
    expect(closed).toEqual([`cs_${one}`]);
    // The first page couldn't be closed because it was just paid.
    stuck.add(`cs_${two}`);
    await expect(payRequest(s.token)).rejects.toThrow(/already paying this/);
    await paid(two);
    expect((await requestOf(s.r.id)).status).toBe("paid");
  });

  it("serves two people with the same link one after the other", async () => {
    const s = await start();
    const r = await Promise.allSettled([payRequest(s.token), payRequest(s.token), payRequest(s.token)]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBeGreaterThan(0);
    const live = (await systemDb().select().from(outboundOrders).where(eq(outboundOrders.requestId, s.r.id))).filter((o) => o.status === "pending" && o.expiresAt > new Date());
    expect(live).toHaveLength(1);
  });

  it("closes a second page when the first one is paid in its last second", async () => {
    const s = await start();
    const one = await begin(s.token);
    // Its time ran out, so starting again is allowed. Then Stripe says it was paid just before that.
    await systemDb().update(outboundOrders).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(outboundOrders.id, one));
    const two = await begin(s.token);
    await paid(one);
    expect(closed).toEqual([`cs_${two}`]);
    expect((await orderOf(two)).expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await orderOf(one)).problem).toBeNull();
    // Whoever didn't finish the second one isn't chased for it.
    await sweepOrders(new Date(Date.now() + 3600_000));
    expect(await events(s, "outbound.order_left")).toHaveLength(0);
  });

  it("says so when it's paid twice after all", async () => {
    const s = await start();
    const one = await begin(s.token);
    const two = await begin(s.token);
    await paid(two);
    await paid(one);
    expect((await orderOf(one)).problem).toMatch(/already paid with order \d+.*Refund one/);
    expect((await orderOf(two)).problem).toBeNull();
  });

  it("can't be paid once it's canceled, and tells the team when somebody just did", async () => {
    const s = await start();
    const id = await begin(s.token);
    expect(await cancelPayRequest(s.actor, s.r.id)).toEqual({ closed: true });
    expect(closed).toEqual([`cs_${id}`]);
    expect(await publicPayRequest(s.token)).toMatchObject({ state: "canceled" });
    await expect(payRequest(s.token)).rejects.toThrow(/nothing to pay/);
    await expect(cancelPayRequest(s.actor, s.r.id)).rejects.toThrow(/already canceled/);
    await expect(sendPayRequest(s.actor, { id: s.r.id, message: null })).rejects.toThrow(/canceled/);
    // Nobody is chased for something that was taken back.
    await sweepOrders(new Date(Date.now() + 3600_000));
    expect((await orderOf(id)).status).toBe("left");
    expect(await events(s, "outbound.order_left")).toHaveLength(0);

    const t = await start();
    const late = await begin(t.token);
    stuck.add(`cs_${late}`);
    expect(await cancelPayRequest(t.actor, t.r.id)).toEqual({ closed: false });
    await paid(late);
    expect((await requestOf(t.r.id)).status).toBe("paid");
    expect((await orderOf(late)).problem).toMatch(/You canceled this request/);
  });

  it("can be started again after leaving, and a workflow hears when they don't", async () => {
    const s = await start();
    const id = await begin(s.token);
    expect(await leaveOrder(last(orderUrl(id).split("/")))).toBe(true);
    expect(await publicPayRequest(s.token)).toMatchObject({ state: "open" });
    const again = await begin(s.token);
    await sweepOrders(new Date(Date.now() + 3600_000));
    expect((await events(s, "outbound.order_left")).map((e) => e.payload)).toEqual([expect.objectContaining({ orderId: again, productIds: [] })]);
    expect(await publicOrder(last(orderUrl(again).split("/")))).toMatchObject({ state: "left", asked: { again: new URL(s.r.url).pathname } });
  });

  it("doesn't take a second payment while one that doesn't match is looked into", async () => {
    const s = await start();
    const id = await begin(s.token);
    await paid(id, 100);
    expect((await orderOf(id)).problem).toMatch(/less than the price/);
    expect((await requestOf(s.r.id)).status).toBe("open");
    expect(await publicPayRequest(s.token)).toMatchObject({ state: "checking" });
    await expect(payRequest(s.token, {}, new Date(Date.now() + 7200_000))).rejects.toThrow(/already paying this/);
  });

  it("leaves nothing behind when Stripe can't be reached, and gets past a page that never opened", async () => {
    const s = await start();
    broken = true;
    await expect(payRequest(s.token)).rejects.toThrow();
    expect(await systemDb().select().from(outboundOrders).where(eq(outboundOrders.requestId, s.r.id))).toHaveLength(0);
    broken = false;
    const id = await begin(s.token);
    await systemDb().update(outboundOrders).set({ checkoutRef: null }).where(eq(outboundOrders.id, id));
    await expect(payRequest(s.token)).rejects.toThrow(/already paying this/);
    await systemDb().update(outboundOrders).set({ createdAt: new Date(Date.now() - 180_000) }).where(eq(outboundOrders.id, id));
    await expect(payRequest(s.token)).resolves.toBeTruthy();
  });
});

describe("the page behind the link", () => {
  it("asks for what's missing and never shows what's on file", async () => {
    const s = await start({ email: "", contactName: "" });
    expect((await publicPayRequest(s.token))!.needs).toEqual({ name: true, email: true });
    await expect(payRequest(s.token)).rejects.toMatchObject({ fieldErrors: { name: ["Enter your name"], email: [expect.stringMatching(/full email/)] } });
    const id = await begin(s.token, { name: "Bo Park", email: " Bo@X.test " });
    expect(await orderOf(id)).toMatchObject({ name: "Bo Park", email: "bo@x.test", company: "Acme Roofing" });
    await paid(id);
    const [c] = await systemDb().select().from(customers).where(eq(customers.organizationId, s.organizationId));
    expect(c).toMatchObject({ firstName: "Bo", email: "bo@x.test", companyName: "Acme Roofing" });

    const t = await start();
    expect(JSON.stringify(await publicPayRequest(t.token))).not.toContain(t.p.email);
    // Somebody else's address can't be put in for the one on file.
    await payRequest(t.token, { name: "Someone Else", email: "else@x.test" });
    expect(last(seen).buyerEmail).toBe(t.p.email);
  });

  it("opens only with its own signature, and only for a business that's still switched on", async () => {
    const s = await start();
    const [id, mac] = s.token.split(".");
    const orderToken = last(orderUrl(s.r.id).split("/"));
    for (const bad of ["", "x", id, `${id}.${"a".repeat(mac.length)}`, orderToken]) {
      expect(await publicPayRequest(bad)).toBeNull();
      await expect(payRequest(bad)).rejects.toThrow();
    }
    await systemDb().update(organizations).set({ billingStatus: "active" }).where(eq(organizations.id, s.organizationId));
    expect(await publicPayRequest(s.token)).toBeNull();
    await expect(payRequest(s.token)).rejects.toThrow();
  });

  it("writes down the first time it's opened", async () => {
    const s = await start();
    await payRequestOpened(s.token);
    await payRequestOpened(s.token);
    const lines = await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, s.p.id));
    expect(lines.filter((l) => l.title.startsWith("Opened the request"))).toHaveLength(1);
  });
});

describe("the team's side", () => {
  it("checks the amount and who may ask", async () => {
    const s = await start();
    const ask = (actor: Agency["actor"], o: object = {}) => askToPay.orThrow(actor, { prospectId: s.p.id, what: "Setup", amount: "100", taxable: false, ...o } as never);
    for (const amount of ["", "0", "0.49", "-5", "abc", "50000.01"]) await expect(ask(s.actor, { amount })).rejects.toMatchObject({ fieldErrors: { amount: [expect.any(String)] } });
    const r = await ask(s.actor);
    expect(await requestOf(r.id)).toMatchObject({ amountCents: 10000, taxBps: null, taxCents: 0, totalCents: 10000 });
    await expect(ask((await addMember(s.actor, "sales", "Rep")).actor)).resolves.toBeTruthy();
    await expect(ask((await addMember(s.actor, "technician", "Tech")).actor)).rejects.toThrow();
    // Another business can't ask, see, send or cancel.
    const other = await createAgency(`Other ${rnd()}`);
    await expect(ask(other.actor)).rejects.toThrow();
    await expect(cancelPayRequest(other.actor, s.r.id)).rejects.toThrow();
    await expect(sendPayRequest(other.actor, { id: s.r.id, message: null })).rejects.toThrow();
    expect((await listPayRequests(other.actor)).rows).toHaveLength(0);
    const plain = await createOrgWithOwner();
    await expect(listPayRequests(plain.actor)).rejects.toThrow();
  });

  it("sends the link only with consent and only with the link in it, and says once that somebody was asked", async () => {
    const s = await start();
    const message = { channel: "email" as const, subject: "Payment", body: `Pay here: ${s.r.url}` };
    await expect(sendPayRequest(s.actor, { id: s.r.id, message })).rejects.toThrow(/Record why/);
    expect(await events(s, "outbound.pay_asked")).toHaveLength(0);
    await setConsent.orThrow(s.actor, { id: s.p.id, basis: "express", note: "Said yes on a call", at: "2026-12-01", dndEmail: false, dndSms: false });
    await expect(sendPayRequest(s.actor, { id: s.r.id, message: { ...message, body: "Pay me" } })).rejects.toThrow(/Leave the link/);
    expect((await sendPayRequest(s.actor, { id: s.r.id, message })).status).toBe("sent");
    await sendPayRequest(s.actor, { id: s.r.id, message: null });
    expect(await events(s, "outbound.pay_asked")).toHaveLength(1);
    expect(last(mail.sent).text).toContain("/p/pay/");
  });

  it("fills in {{payment_link}} with what's still open, and sends nothing without one", async () => {
    const s = await start();
    await setConsent.orThrow(s.actor, { id: s.p.id, basis: "express", note: "Said yes on a call", at: "2026-12-01", dndEmail: false, dndSms: false });
    const send = () => messageProspect(s.actor, { prospectId: s.p.id, channel: "email", subject: "Reminder", body: "Pay here: {{payment_link}}" });
    await send();
    expect(last(mail.sent).text).toContain("/p/pay/");
    await cancelPayRequest(s.actor, s.r.id);
    await expect(send()).rejects.toThrow(/payment_link/);
  });

  it("goes along when two prospects are merged", async () => {
    const s = await start();
    const keep = await addProspect.orThrow(s.actor, { company: "Acme Roofing Ltd", contactName: "Ann Lee", phone: "", email: `k${rnd()}@x.test` });
    await mergeProspects.orThrow(s.actor, { keepId: keep.id, dropId: s.p.id });
    expect((await requestOf(s.r.id)).prospectId).toBe(keep.id);
    await expect(payRequest(s.token)).resolves.toBeTruthy();
  });
});
