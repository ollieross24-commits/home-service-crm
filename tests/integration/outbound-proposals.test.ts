import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, domainEvents, invoiceItems, invoices, notifications, organizations, outboundDeals, outboundMessages, outboundProposals, outboundProspects, signatures } from "@/server/db/schema";
import { addProspect, copyProposal, declineProposal, deleteProposal, deleteProspect, invoiceProposal, listProposalTemplates, mergeProspects, proposalDetail, proposalOpened, prospectDetail, publicProposal, saveProposal, saveProposalTemplate, sendProposal, setConsent, signProposal, startProposal, withdrawProposal } from "@/server/domain/outbound";
import { signId } from "@/server/security/signed";
import { BLANK, newItem, type ProposalBody } from "@/lib/proposals";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";
import { payments, outboundActivity } from "@/server/db/schema";
import { handleProviderEvent, startCardCheckout } from "@/server/domain/payments";
import { issueInvoice, voidInvoice } from "@/server/domain/invoices";
import { setPaymentProviderForTests } from "@/server/integrations/payments";
import type { CheckoutRequest, PaymentProvider } from "@/server/integrations/payments/types";
import { payProposal } from "@/server/domain/outbound";
import { processEvents } from "@/server/events/processor";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; html: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: { to: string; html: string; text: string }) => { mail.sent.push(m); return { data: { id: "x" }, error: null }; } }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
beforeEach(() => { process.env.RESEND_API_KEY = "test"; mail.sent.length = 0; });

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const rnd = () => Math.random().toString(36).slice(2, 8);
const site = { ...newItem(false), id: "site1", name: "Website", cents: 250_000 };
const care = { ...newItem(true), id: "care1", name: "Care plan", cents: 9900 };
const extra = { ...newItem(true), id: "extr1", name: "Blog posts", cents: 20_000, optional: true };
const body: ProposalBody = { ...BLANK, items: [site, care, extra], taxBps: 1500, taxName: "HST", terms: "Due when you sign." };
const meta = { ip: "203.0.113.7", userAgent: "test" };

async function setup() {
  const a = await createAgency(`Props ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Water St" }).where(eq(organizations.id, a.organizationId));
  const { id: prospectId } = await addProspect.orThrow(a.actor, { company: "MacPhee Plumbing", contactName: "Pat MacPhee", email: `pat-${rnd()}@example.com`, phone: `902555${Math.floor(1000 + Math.random() * 8999)}` });
  const make = async (o: object = {}) => (await saveProposal.orThrow(a.actor, { prospectId, title: "A new website", body, validUntil: "", ...o })).id;
  const token = (id: string) => signId("proposal", id);
  const sign = async (id: string, o: object = {}) => signProposal(token(id), { version: (await publicProposal(token(id)))!.version, chosen: [], signerName: "Pat MacPhee", signatureImage: PNG, agree: true, ...o }, meta);
  const get = async (id: string) => (await systemDb().select().from(outboundProposals).where(eq(outboundProposals.id, id)))[0];
  const deal = async () => (await systemDb().select().from(outboundDeals).where(eq(outboundDeals.prospectId, prospectId)).orderBy(desc(outboundDeals.createdAt)))[0];
  return { ...a, prospectId, make, token, sign, get, deal };
}

describe("proposals", () => {
  it("nobody outside sees a draft, or a link made for something else", async () => {
    const s = await setup();
    const id = await s.make();
    expect(await publicProposal(s.token(id))).toBeNull();
    await sendProposal(s.actor, { id, message: null });
    expect((await publicProposal(s.token(id)))?.title).toBe("A new website");
    expect(await publicProposal(signId("book", id))).toBeNull();
    expect(await publicProposal(`${s.token(id).slice(0, -2)}xx`)).toBeNull();
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, s.organizationId));
    expect(await publicProposal(s.token(id))).toBeNull();
  });

  it("sharing the link puts the deal at the proposal stage with the price on it", async () => {
    const s = await setup();
    const id = await s.make();
    expect((await sendProposal(s.actor, { id, message: null })).status).toBe("shared");
    expect(await s.deal()).toMatchObject({ status: "open", setupFeeCents: 250_000, monthlyCents: 9900 });
    expect((await prospectDetail(s.actor, s.prospectId)).prospect.stage).toBe("proposal");
    expect(mail.sent).toHaveLength(0);
  });

  it("emails it only with consent, and nothing changes when that's missing", async () => {
    const s = await setup();
    const id = await s.make();
    const { url } = await proposalDetail(s.actor, id);
    const message = { channel: "email" as const, subject: "Your proposal", body: `Hi {{first_name}}, here it is: ${url}` };
    await expect(sendProposal(s.actor, { id, message })).rejects.toThrow(/Record why/);
    expect((await s.get(id)).status).toBe("draft");
    await setConsent.orThrow(s.actor, { id: s.prospectId, basis: "express", note: "On the phone", at: "", dndEmail: false, dndSms: false });
    await expect(sendProposal(s.actor, { id, message: { ...message, body: "No link" } })).rejects.toThrow(/Leave the link/);
    expect((await sendProposal(s.actor, { id, message })).status).toBe("sent");
    expect(mail.sent[0].text).toContain(url);
    expect((await systemDb().select().from(outboundMessages).where(eq(outboundMessages.prospectId, s.prospectId)))[0]).toMatchObject({ source: "proposal", status: "sent" });
  });

  it("signing wins the deal, keeps what was agreed, and only happens once", async () => {
    const s = await setup();
    const id = await s.make();
    await sendProposal(s.actor, { id, message: null });
    const both = await Promise.allSettled([s.sign(id, { chosen: ["extr1", "site1", "nope"] }), s.sign(id)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const p = await s.get(id);
    expect(p.status).toBe("signed");
    expect((await systemDb().select().from(signatures).where(eq(signatures.entityId, id))).map((x) => [x.signerName, x.ip])).toEqual([["Pat MacPhee", "203.0.113.7"]]);
    expect((await s.deal()).status).toBe("won");
    expect((await systemDb().select().from(domainEvents).where(and(eq(domainEvents.organizationId, s.organizationId), eq(domainEvents.type, "outbound.proposal_signed"))))).toHaveLength(1);
    expect((await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId))).some((n) => n.title.includes("signed your proposal"))).toBe(true);
    await expect(saveProposal.orThrow(s.actor, { id, prospectId: s.prospectId, title: "Changed", body, validUntil: "" })).rejects.toThrow(/can't be changed/);
    await expect(deleteProposal.orThrow(s.actor, { id })).rejects.toThrow(/record/);
    await expect(sendProposal(s.actor, { id, message: null })).rejects.toThrow(/already signed/);
    await expect(declineProposal(s.token(id), "no")).rejects.toThrow(/already signed/);
  });

  it("won't take a signature on a version they didn't read, or too late, or taken back", async () => {
    const s = await setup();
    const id = await s.make();
    await sendProposal(s.actor, { id, message: null });
    const old = (await publicProposal(s.token(id)))!.version;
    await saveProposal.orThrow(s.actor, { id, prospectId: s.prospectId, title: "A new website", body: { ...body, items: [{ ...site, cents: 900_000 }] }, validUntil: "" });
    await expect(s.sign(id, { version: old })).rejects.toThrow(/changed since/);
    await systemDb().update(outboundProposals).set({ validUntil: "2020-01-01" }).where(eq(outboundProposals.id, id));
    expect((await publicProposal(s.token(id)))?.status).toBe("expired");
    await expect(s.sign(id)).rejects.toThrow(/can't be answered/);
    await systemDb().update(outboundProposals).set({ validUntil: null }).where(eq(outboundProposals.id, id));
    await withdrawProposal.orThrow(s.actor, { id });
    const gone = (await publicProposal(s.token(id)))!;
    expect([gone.status, gone.title, gone.body.items]).toEqual(["withdrawn", "", []]);
    await expect(s.sign(id)).rejects.toThrow(/can't be answered/);
    await expect(s.sign(id, { signatureImage: "javascript:alert(1)" })).rejects.toThrow();
  });

  it("tells you the first time it's opened, and why it was turned down", async () => {
    const s = await setup();
    const id = await s.make();
    await sendProposal(s.actor, { id, message: null });
    await proposalOpened(s.token(id));
    await proposalOpened(s.token(id));
    expect((await s.get(id)).opens).toBe(2);
    const told = async () => (await systemDb().select().from(notifications).where(eq(notifications.organizationId, s.organizationId))).filter((n) => n.type === "outbound.proposal").map((n) => n.title);
    expect(await told()).toEqual(["MacPhee Plumbing is reading your proposal"]);
    await declineProposal(s.token(id), " Too   much ");
    expect(await s.get(id)).toMatchObject({ status: "declined", declineReason: "Too much" });
    expect((await s.deal()).status).toBe("open");
    await sendProposal(s.actor, { id, message: null });
    expect((await s.get(id)).status).toBe("sent");
  });

  it("makes one draft invoice from what they signed, for the customer they already are or a new one", async () => {
    const s = await setup();
    const id = await s.make();
    await expect(invoiceProposal.orThrow(s.actor, { id, firstMonth: true })).rejects.toThrow(/isn't signed/);
    await sendProposal(s.actor, { id, message: null });
    await s.sign(id);
    const inv = await invoiceProposal.orThrow(s.actor, { id, firstMonth: true });
    const [i] = await systemDb().select().from(invoices).where(eq(invoices.id, inv.id));
    expect(i).toMatchObject({ status: "draft", subtotalCents: 259_900, taxCents: 38_985 });
    expect((await systemDb().select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id))).map((x) => x.name).sort()).toEqual(["Care plan, first month", "Website"]);
    await expect(invoiceProposal.orThrow(s.actor, { id, firstMonth: true })).rejects.toThrow(/already has/);
    const again = await s.make();
    await sendProposal(s.actor, { id: again, message: null });
    await s.sign(again);
    await invoiceProposal.orThrow(s.actor, { id: again, firstMonth: false });
    expect(await systemDb().select().from(customers).where(eq(customers.organizationId, s.organizationId))).toHaveLength(1);
  });

  it("keeps a signed one when the prospect goes, and follows a merge", async () => {
    const s = await setup();
    const signed = await s.make();
    await sendProposal(s.actor, { id: signed, message: null });
    await s.sign(signed);
    const draft = (await copyProposal.orThrow(s.actor, { id: signed })).id;
    const { id: keepId } = await addProspect.orThrow(s.actor, { company: "MacPhee Ltd" });
    await mergeProspects.orThrow(s.actor, { keepId, dropId: s.prospectId });
    expect((await s.get(signed)).prospectId).toBe(keepId);
    await deleteProspect.orThrow(s.actor, { id: keepId });
    expect(await s.get(draft)).toBeUndefined();
    expect(await s.get(signed)).toMatchObject({ prospectId: null, status: "signed" });
    expect((await publicProposal(s.token(signed)))?.signature?.signerName).toBe("Pat MacPhee");
    expect(await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, keepId))).toHaveLength(0);
  });

  it("starts from a template with their details in, and stays inside one business", async () => {
    const [a, b] = [await setup(), await setup()];
    await saveProposalTemplate.orThrow(a.actor, { name: "Standard", title: "Site for {{company}}", body });
    await saveProposalTemplate.orThrow(a.actor, { name: "standard", title: "Website for {{company}}", body });
    const [t, ...more] = await listProposalTemplates(a.actor);
    expect(more).toEqual([]);
    const s = await startProposal(a.actor, a.prospectId, t.id);
    expect(s.title).toBe("Website for MacPhee Plumbing");
    expect(s.body.items.map((i) => i.id)).not.toContain("site1");
    expect((await startProposal(b.actor, b.prospectId, t.id)).title).toBe("Proposal for MacPhee Plumbing");
    const id = await a.make();
    for (const go of [() => proposalDetail(b.actor, id), () => saveProposal.orThrow(b.actor, { id, prospectId: b.prospectId, title: "x", body, validUntil: "" }), () => sendProposal(b.actor, { id, message: null }), () => saveProposal.orThrow(b.actor, { prospectId: a.prospectId, title: "x", body, validUntil: "" })]) await expect(go()).rejects.toThrow(/not found/i);
    const shop = await createOrgWithOwner();
    await expect(saveProposal.orThrow(shop.actor, { prospectId: a.prospectId, title: "x", body, validUntil: "" })).rejects.toThrow(/not found/i);
  });
});

describe("paying when they sign", () => {
  const seen: CheckoutRequest[] = [];
  const cards = { on: true };
  const fake: PaymentProvider = {
    name: "stripe",
    isConfigured: () => cards.on,
    createCheckout: async (req) => (seen.push(req), { url: `https://checkout.test/${seen.length}`, ref: `cs_${req.invoiceId}_${seen.length}` }),
    refund: async () => ({ ref: "re_x", status: "pending" }),
    parseWebhook: async () => { throw new Error("not used"); },
  };
  beforeEach(() => { seen.length = 0; cards.on = true; setPaymentProviderForTests(fake); });
  afterEach(() => setPaymentProviderForTests(null));

  /** Stripe says the last checkout was paid. */
  const paid = (account: string | null = null) => {
    const req = seen.at(-1)!;
    const ref = `cs_${req.invoiceId}_${seen.length}`;
    return handleProviderEvent("stripe", `evt_${rnd()}`, "checkout.session.completed", {}, { kind: "payment.succeeded", eventId: "e", organizationId: req.organizationId, invoiceId: req.invoiceId, checkoutRef: ref, paymentRef: `pi_${ref}`, amountCents: req.amountCents, currency: "cad", tipCents: 0, feeCents: null, at: new Date() }, account);
  };
  const half = { ...body, pay: { percent: 50, firstMonth: true } };
  const signed = async (s: Awaited<ReturnType<typeof setup>>, b: ProposalBody = half, o: object = {}) => {
    const id = await s.make({ body: b });
    await sendProposal(s.actor, { id, message: null });
    await s.sign(id, o);
    return id;
  };
  const invoiceOf = async (id: string) => (await systemDb().select().from(invoices).innerJoin(outboundProposals, eq(outboundProposals.invoiceId, invoices.id)).where(eq(outboundProposals.id, id)))[0]?.invoices;

  it("makes a real invoice at signing, charges only the deposit, and leaves the rest on the invoice", async () => {
    const s = await setup();
    const id = await signed(s, half, { chosen: ["extr1"] });
    // Website 2,500 once, care plan and blog posts 299 for the first month, 15% on everything.
    const inv = await invoiceOf(id);
    expect(inv).toMatchObject({ status: "open", totalCents: 321_885, amountPaidCents: 0 });
    const due = 143_750 + 34_385;
    expect((await s.get(id)).signed).toMatchObject({ dueCents: due });
    const before = (await publicProposal(s.token(id)))!;
    expect(before).toMatchObject({ canPay: true, bill: { now: due, left: 321_885, paid: 0 } });
    expect(await payProposal(s.token(id))).toBe("https://checkout.test/1");
    expect(seen[0]).toMatchObject({ amountCents: due, tipCents: 0, saveCard: false, invoiceId: inv.id });
    expect(seen[0].successUrl).toMatch(/\/p\/proposal\/[^/]+\?checkout=success$/);
    expect(await paid()).toBe("processed");
    expect((await publicProposal(s.token(id)))!.bill).toMatchObject({ now: 0, left: 321_885 - due, paid: due });
    expect(await invoiceOf(id)).toMatchObject({ status: "partially_paid", amountPaidCents: due });
    await expect(payProposal(s.token(id))).rejects.toThrow(/already paid/);
    // The rest goes through the invoice as usual.
    await startCardCheckout(inv.publicToken, 0, { saveCard: false });
    expect(seen[1].amountCents).toBe(321_885 - due);
    expect(seen[1].successUrl).toContain("/p/invoice/");
  });

  it("puts the payment on their timeline and tells workflows once", async () => {
    const s = await setup();
    const id = await signed(s);
    await payProposal(s.token(id));
    await paid();
    await startCardCheckout((await invoiceOf(id)).publicToken, 0, { saveCard: false });
    await paid();
    // The test database keeps older events, and they go first.
    await processEvents({ limit: 20_000 });
    const told = await systemDb().select().from(domainEvents).where(and(eq(domainEvents.organizationId, s.organizationId), eq(domainEvents.type, "outbound.proposal_paid")));
    expect(told.map((e) => [e.entityId, e.payload])).toEqual([[s.prospectId, { proposalId: id }]]);
    const lines = (await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, s.prospectId))).map((a) => a.title);
    expect(lines.filter((t) => t.startsWith("Paid $"))).toHaveLength(2);
    expect((await invoiceOf(id)).status).toBe("paid");
  });

  it("does nothing extra when nothing is due, or only extras they left out", async () => {
    const s = await setup();
    for (const b of [body, { ...body, pay: { percent: 0, firstMonth: false } }, { ...body, items: [{ ...site, optional: true }], pay: { percent: 100, firstMonth: false } }]) {
      const id = await signed(s, b);
      expect(await invoiceOf(id)).toBeUndefined();
      expect((await publicProposal(s.token(id)))!.bill).toBeNull();
      await expect(payProposal(s.token(id))).rejects.toThrow(/not found/i);
    }
    expect(await systemDb().select().from(customers).where(eq(customers.organizationId, s.organizationId))).toHaveLength(0);
  });

  it("can't be paid before signing, after the invoice is canceled, on somebody else's link, or once the agency is closed", async () => {
    const s = await setup();
    const open = await s.make({ body: half });
    await sendProposal(s.actor, { id: open, message: null });
    await expect(payProposal(s.token(open))).rejects.toThrow(/not found/i);
    await expect(payProposal(signId("book", open))).rejects.toThrow(/not found/i);
    const id = await signed(s);
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, s.organizationId));
    await expect(payProposal(s.token(id))).rejects.toThrow(/not found/i);
    await systemDb().update(organizations).set({ billingStatus: "exempt" }).where(eq(organizations.id, s.organizationId));
    await voidInvoice.orThrow(s.actor, { id: (await invoiceOf(id)).id, reason: "Changed their mind" });
    expect((await publicProposal(s.token(id)))!.bill).toBeNull();
    await expect(payProposal(s.token(id))).rejects.toThrow(/not found/i);
    expect(seen).toHaveLength(0);
  });

  it("never asks for more than what's left, also after money came in another way", async () => {
    const s = await setup();
    const id = await signed(s);
    const inv = await invoiceOf(id);
    const { recordPayment } = await import("@/server/domain/payments");
    await recordPayment.orThrow(s.actor, { invoiceId: inv.id, amount: "1000", method: "etransfer" });
    const { bill } = (await publicProposal(s.token(id)))!;
    expect(bill).toMatchObject({ paid: 100_000, now: (await s.get(id)).signed!.dueCents! - 100_000 });
    await payProposal(s.token(id));
    expect(seen[0].amountCents).toBe(bill!.now);
  });

  it("matches a customer by email, not by a shared phone number, and switches on no messages", async () => {
    const s = await setup();
    const [p] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, s.prospectId));
    const { createCustomer } = await import("@/server/domain/customers");
    await createCustomer.orThrow(s.actor, { type: "residential", firstName: "Same", lastName: "Phone", phone: p.phone!, email: "other@example.com" });
    const id = await signed(s);
    const all = await systemDb().select().from(customers).where(eq(customers.organizationId, s.organizationId));
    const made = all.find((c) => c.id !== all.find((x) => x.firstName === "Same")!.id)!;
    expect((await invoiceOf(id)).customerId).toBe(made.id);
    expect(made).toMatchObject({ companyName: "MacPhee Plumbing", smsOptIn: false, emailOptIn: false });
    await signed(s);
    expect(await systemDb().select().from(customers).where(eq(customers.organizationId, s.organizationId))).toHaveLength(2);
  });

  it("still signs when cards aren't set up, and shows the invoice instead", async () => {
    cards.on = false;
    const s = await setup();
    const id = await signed(s);
    expect(await publicProposal(s.token(id))).toMatchObject({ status: "signed", canPay: false, bill: { url: expect.stringContaining("/p/invoice/") } });
    await expect(payProposal(s.token(id))).rejects.toThrow(/aren't set up/);
    expect(await systemDb().select().from(payments).where(eq(payments.organizationId, s.organizationId))).toHaveLength(0);
  });

  it("two signatures at once make one invoice, and changing what's due means reading it again", async () => {
    const s = await setup();
    const id = await s.make({ body: half });
    await sendProposal(s.actor, { id, message: null });
    const old = (await publicProposal(s.token(id)))!.version;
    await saveProposal.orThrow(s.actor, { id, prospectId: s.prospectId, title: "A new website", body: { ...half, pay: { percent: 100, firstMonth: true } }, validUntil: "" });
    await expect(s.sign(id, { version: old })).rejects.toThrow(/changed since/);
    const both = await Promise.allSettled([s.sign(id), s.sign(id)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await systemDb().select().from(invoices).where(eq(invoices.organizationId, s.organizationId))).toHaveLength(1);
    await expect(invoiceProposal.orThrow(s.actor, { id, firstMonth: true })).rejects.toThrow(/already has/);
    await expect(issueInvoice.orThrow(s.actor, { id: (await invoiceOf(id)).id })).resolves.toMatchObject({ alreadyIssued: true });
  });

  it("only somebody who can make invoices decides on it, and others can use what's in a template", async () => {
    const s = await setup();
    const rep = await addMember(s.actor, "sales", "Riley Rep");
    const save = (b: ProposalBody, id?: string) => saveProposal.orThrow(rep.actor, { id, prospectId: s.prospectId, title: "By Riley", body: b, validUntil: "" });
    await expect(save(half)).rejects.toThrow(/Someone who can make invoices/);
    await expect(saveProposalTemplate.orThrow(rep.actor, { name: "Mine", title: "x", body: half })).rejects.toThrow(/Someone who can make invoices/);
    const { id } = await save(body);
    await expect(save(half, id)).rejects.toThrow(/Someone who can make invoices/);
    // Set by the owner on this one: they can still fix the words, but not ask for more.
    await saveProposal.orThrow(s.actor, { id, prospectId: s.prospectId, title: "By Riley", body: half, validUntil: "" });
    await save({ ...half, terms: "Fixed a typo." }, id);
    await expect(save({ ...half, pay: { percent: 100, firstMonth: true } }, id)).rejects.toThrow(/Someone who can make invoices/);
    await saveProposalTemplate.orThrow(s.actor, { name: "Half now", title: "x", body: half });
    await save(half);
    await expect(save({ ...half, pay: { percent: 60, firstMonth: true } })).rejects.toThrow(/Someone who can make invoices/);
  });

  it("an address that isn't one, or a very long name, doesn't get in the way of signing", async () => {
    const s = await setup();
    const id = await s.make({ body: half });
    await sendProposal(s.actor, { id, message: null });
    await systemDb().update(outboundProspects).set({ email: "not an address", phone: "9".repeat(60), contactName: `${"Very".repeat(40)} ${"Long".repeat(40)}` }).where(eq(outboundProspects.id, s.prospectId));
    await s.sign(id);
    expect((await invoiceOf(id)).status).toBe("open");
    expect(await payProposal(s.token(id))).toContain("checkout.test");
    expect(seen[0].customerEmail).toBeNull();
  });
});
