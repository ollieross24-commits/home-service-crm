import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { files, invoices, organizations, outboundActivity, outboundMessages, outboundOrders, outboundPayRequests, outboundProposals, outboundProspects, outboundSubscriptions } from "@/server/db/schema";
import { addProspect, askToPay, cancelPayRequest, confirmContact, makeMain, mergeProspects, messageProspect, processDueMessages, prospectDetail, replacePortalLink, saveBookingType, savePerson, saveProposal, sendPayRequest, sendProposal, setConsent, setPortalOpen, shareFile, signProposal, publicProposal, updateProspect } from "@/server/domain/outbound";
import { bookForProspect, publicSlots } from "@/server/domain/outbound/bookings";
import { clientFile, clientPage, clientPageOpened, portalFinder, sendPortalAgain, type ClientPage } from "@/server/domain/outbound/portal";
import { portalUrl } from "@/server/domain/outbound/portal-links";
import { intakeProspect } from "@/server/domain/outbound/intake";
import { queueMessage } from "@/server/domain/outbound/messages";
import { visitorCtx } from "@/server/domain/outbound/gate";
import { addCourseMember, saveCourse, setCourseLive } from "@/server/domain/courses";
import { uploadFile } from "@/server/domain/files";
import { signId } from "@/server/security/signed";
import { newLesson, newSection } from "@/lib/courses";
import { BLANK, newItem } from "@/lib/proposals";
import { addMember, createOrgWithOwner } from "../support/factories";
import { createAgency } from "../support/agency";

type Mail = { to: string | string[]; subject: string; html: string; text: string };
const mail = vi.hoisted(() => ({ sent: [] as Mail[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: Mail) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

const rnd = () => Math.random().toString(36).slice(2, 9);
const digits = () => `902${Math.floor(2000000 + Math.random() * 7999999)}`;
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const last = (url: string) => url.split("/").at(-1)!;
const pdf = () => { const b = new Uint8Array(200); b.set(new TextEncoder().encode("%PDF-1.4")); return b; };

async function setup(o: { email?: string; phone?: string } = {}) {
  const a = await createAgency(`Page ${rnd()}`);
  const [org] = await systemDb().update(organizations).set({ addressLine1: "1 Water St", city: "Summerside", email: "us@agency.test" }).where(eq(organizations.id, a.organizationId)).returning();
  const add = async (company: string, v: { email?: string; phone?: string } = {}) => {
    const { id } = await addProspect.orThrow(a.actor, { company, contactName: "Dana Smith", email: v.email ?? `dana${rnd()}@x.test`, phone: v.phone ?? digits() });
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  const id = await add("Island HVAC", o);
  const row = async (of = id) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, of)))[0];
  const token = async (of = id) => last(portalUrl(await row(of)));
  const page = async (of = id) => (await clientPage(await token(of))) as ClientPage;
  const visitor = (v: { email?: string; phone?: string; name?: string }) => withSystemTenant({ organizationId: a.organizationId, userId: null }, (tx) => intakeProspect(visitorCtx(tx, a.organizationId), { source: "Form", consentNote: "Form", ...v }));
  const order = async (email: string, v: Partial<typeof outboundOrders.$inferInsert> = {}) =>
    (await systemDb().insert(outboundOrders).values({ organizationId: a.organizationId, number: Math.floor(Math.random() * 1e6), status: "paid", lines: [{ productId: "", name: "Photo day", unitCents: 20000, quantity: 1, taxBps: null }], currency: "cad", itemsCents: 20000, totalCents: 20000, name: "Dana Smith", email, prospectId: id, expiresAt: new Date(), paidAt: new Date(), ...v }).returning())[0];
  const timeline = async (of = id) => (await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, of))).map((x) => x.title);
  return { ...a, org, id, add, row, token, page, visitor, order, timeline };
}
const body = { ...BLANK, items: [{ ...newItem(false), id: "site1", name: "Website", cents: 250_000 }], terms: "Due when you sign." };
const send = { channel: "email" as const, subject: "Your page", body: "Hi, [Open your page]({{portal_link}})" };

describe("the client page", () => {
  it("lists what went to them, and nothing the team hasn't sent", async () => {
    const s = await setup();
    const draft = (await saveProposal.orThrow(s.actor, { prospectId: s.id, title: "Secret draft", body, validUntil: "" })).id;
    const sent = (await saveProposal.orThrow(s.actor, { prospectId: s.id, title: "A new website", body, validUntil: "" })).id;
    const back = (await saveProposal.orThrow(s.actor, { prospectId: s.id, title: "Taken back", body, validUntil: "" })).id;
    for (const id of [sent, back]) await sendProposal(s.actor, { id, message: null });
    await systemDb().update(outboundProposals).set({ status: "withdrawn" }).where(eq(outboundProposals.id, back));
    const quiet = await askToPay.orThrow(s.actor, { prospectId: s.id, what: "Not sent yet", amount: "10", taxable: false, note: "" });
    const asked = await askToPay.orThrow(s.actor, { prospectId: s.id, what: "Deposit", amount: "500", taxable: false, note: "" });
    const gone = await askToPay.orThrow(s.actor, { prospectId: s.id, what: "Canceled one", amount: "5", taxable: false, note: "" });
    for (const r of [asked, gone]) await sendPayRequest(s.actor, { id: r.id, message: null });
    await cancelPayRequest(s.actor, gone.id);
    const f = await uploadFile(s.actor, { name: "Private notes.pdf", bytes: pdf(), kind: "document", entityType: "prospect", entityId: s.id });
    await systemDb().update(outboundProspects).set({ notes: "Hard to deal with", tags: ["difficult"] }).where(eq(outboundProspects.id, s.id));

    const d = await s.page();
    expect(d.proposals.map((p) => [p.title, p.state])).toEqual([["A new website", "sent"]]);
    expect(d.requests.map((r) => r.what)).toEqual(["Deposit"]);
    expect(d.files).toEqual([]);
    const all = JSON.stringify(d);
    for (const x of ["Secret draft", "Taken back", "Not sent yet", "Canceled one", "Private notes", "Hard to deal with", "difficult", draft, quiet.id, f.id]) expect(all).not.toContain(x);
    // Each line leads to a page that's really theirs.
    expect((await publicProposal(last(d.proposals[0].url)))?.title).toBe("A new website");
  });

  it("shows a proposal's invoice, with what's due at signing first", async () => {
    const s = await setup();
    const { id } = await saveProposal.orThrow(s.actor, { prospectId: s.id, title: "A new website", body: { ...body, pay: { percent: 40, firstMonth: false } }, validUntil: "" });
    await sendProposal(s.actor, { id, message: null });
    const t = signId("proposal", id);
    await signProposal(t, { version: (await publicProposal(t))!.version, chosen: [], signerName: "Dana Smith", signatureImage: PNG, agree: true }, { ip: null, userAgent: null });
    const [p] = await systemDb().select().from(outboundProposals).where(eq(outboundProposals.id, id));
    let d = await s.page();
    expect(d.proposals[0].state).toBe("signed");
    expect(d.bills).toHaveLength(1);
    expect(d.bills[0]).toMatchObject({ total: 250_000, left: 250_000, nowDue: p.signed!.dueCents, url: expect.stringContaining("/p/proposal/") });
    await systemDb().update(invoices).set({ amountPaidCents: p.signed!.dueCents!, dueDate: "2020-01-01" }).where(eq(invoices.id, p.invoiceId!));
    d = await s.page();
    expect(d.bills[0]).toMatchObject({ nowDue: 0, left: 250_000 - p.signed!.dueCents!, soon: true, late: true, url: expect.stringContaining("/p/invoice/") });
    await systemDb().update(invoices).set({ dueDate: "2099-01-01" }).where(eq(invoices.id, p.invoiceId!));
    expect((await s.page()).bills[0]).toMatchObject({ soon: false, late: false });
    await systemDb().update(invoices).set({ status: "void" }).where(eq(invoices.id, p.invoiceId!));
    expect((await s.page()).bills).toEqual([]);
  });

  it("only shows an order made with one of their own addresses, or one the team asked for", async () => {
    const s = await setup();
    const { email } = await s.row();
    await savePerson.orThrow(s.actor, { prospectId: s.id, name: "Bo Books", email: "books@hvac.test" });
    const mine = await s.order(email!.toUpperCase());
    const theirs = await s.order("books@hvac.test");
    // Same phone number typed by somebody else.
    const stranger = await s.order("stranger@else.test");
    const ask = await askToPay.orThrow(s.actor, { prospectId: s.id, what: "Deposit", amount: "200", taxable: false, note: "" });
    const paid = await s.order("accounts@bank.test", { requestId: ask.id });
    await systemDb().update(outboundPayRequests).set({ status: "paid" }).where(eq(outboundPayRequests.id, ask.id));
    await s.order(email!, { status: "pending" });
    const sub = (orderId: string, v: Partial<typeof outboundSubscriptions.$inferInsert> = {}) => systemDb().insert(outboundSubscriptions).values({ organizationId: s.organizationId, orderId, prospectId: s.id, line: mine.lines[0], every: "month", currency: "cad", itemsCents: 100, totalCents: 100, providerRef: `sub_${rnd()}`, ...v });
    await sub(mine.id, { status: "late" });
    await sub(stranger.id);
    await sub(theirs.id, { status: "ended" });
    const d = await s.page();
    expect(d.orders.map((o) => o.number).sort()).toEqual([mine.number, theirs.number, paid.number].sort());
    expect(d.plans.map((p) => p.state)).toEqual(["late"]);
  });

  it("lists meetings and courses that are theirs", async () => {
    const s = await setup();
    const hours = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]]));
    const { id: typeId, slug } = await saveBookingType.orThrow(s.actor, { name: "Kickoff", minutes: 30, how: "phone", hostIds: [s.owner.id], hours, noticeHours: 1 } as never);
    const [at] = await publicSlots(slug, new Date().toISOString(), new Date(Date.now() + 8 * 86400_000).toISOString());
    await bookForProspect(s.actor, { prospectId: s.id, typeId, at });
    const { email } = await s.row();
    const sections = [newSection("Start", [{ ...newLesson("First lesson"), id: "aaaa", body: "Words" }])];
    const course = await saveCourse.orThrow(s.actor, { title: "Getting started", summary: "", coverId: "", open: false, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", talk: false, sections });
    await setCourseLive.orThrow(s.actor, { id: course.id, live: true });
    await addCourseMember.orThrow(s.actor, { courseId: course.id, name: "Dana Smith", email: email! });
    const d = await s.page();
    expect(d.meetings.map((m) => m.startsAt.toISOString())).toEqual([at]);
    expect(d.courses).toMatchObject([{ title: "Getting started", name: "Dana Smith", state: "new" }]);
    await setCourseLive.orThrow(s.actor, { id: course.id, live: false });
    expect((await s.page()).courses).toEqual([]);
  });

  it("a file is on it only while somebody shares it", async () => {
    const s = await setup();
    const other = await s.add("Other Ltd");
    const f = await uploadFile(s.actor, { name: "Brand guide.pdf", bytes: pdf(), kind: "document", entityType: "prospect", entityId: s.id });
    const t = await s.token();
    expect(await clientFile(t, f.id)).toBeNull();
    await shareFile.orThrow(s.actor, { id: f.id, shared: true });
    expect((await s.page()).files.map((x) => x.name)).toEqual(["Brand guide.pdf"]);
    expect(await clientFile(t, f.id)).toMatchObject({ name: "Brand guide.pdf", type: "application/pdf", inline: true });
    // Not with somebody else's link, a changed one, or an id that isn't one.
    expect(await clientFile(await s.token(other), f.id)).toBeNull();
    expect(await clientFile(`${t.slice(0, -2)}xx`, f.id)).toBeNull();
    expect(await clientFile(t, "nope")).toBeNull();
    await systemDb().update(files).set({ contentType: "text/html" }).where(eq(files.id, f.id));
    expect((await clientFile(t, f.id))?.inline).toBe(false);
    await shareFile.orThrow(s.actor, { id: f.id, shared: false });
    expect(await clientFile(t, f.id)).toBeNull();
    const elsewhere = await createAgency();
    await expect(shareFile.orThrow(elsewhere.actor, { id: f.id, shared: true })).rejects.toThrow(/not found/);
  });
});

describe("the link", () => {
  it("can be replaced and turned off, and never works made up or without the agency", async () => {
    const s = await setup();
    const old = await s.token();
    expect(await clientPage(signId("client", s.id))).toBeNull();
    expect(await clientPage(signId("client:2", s.id))).toBeNull();
    expect(await clientPage(signId("proposal", s.id))).toBeNull();
    expect(await clientPage("")).toBeNull();
    await replacePortalLink.orThrow(s.actor, { id: s.id });
    expect(await clientPage(old)).toMatchObject({ gone: true, off: false });
    expect(JSON.stringify(await clientPage(old))).not.toContain("Island HVAC");
    expect((await s.page()).company).toBe("Island HVAC");
    await setPortalOpen.orThrow(s.actor, { id: s.id, open: false });
    expect(await clientPage(await s.token())).toMatchObject({ gone: true, off: true });
    await expect(messageProspect(s.actor, { prospectId: s.id, ...send, sendAt: null })).rejects.toThrow(/turned off/);
    await setPortalOpen.orThrow(s.actor, { id: s.id, open: true });
    expect((await s.page()).gone).toBe(false);
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, s.organizationId));
    expect(await clientPage(await s.token())).toBeNull();
    expect(await portalFinder(s.org.slug)).toBeNull();
  });

  it("is only changed by people who may, in that business", async () => {
    const s = await setup();
    const tech = await addMember(s.actor, "technician", "Tia Tech");
    const other = await createOrgWithOwner();
    for (const actor of [tech.actor, other.actor]) {
      await expect(replacePortalLink.orThrow(actor, { id: s.id })).rejects.toThrow();
      await expect(setPortalOpen.orThrow(actor, { id: s.id, open: false })).rejects.toThrow();
      await expect(confirmContact.orThrow(actor, { id: s.id, what: "email", value: "x@x.test" })).rejects.toThrow();
    }
    expect((await s.row()).portalKey).toBe(1);
  });

  it("notes once a day that they opened it", async () => {
    const s = await setup();
    const t = await s.token();
    await Promise.all([clientPageOpened(t), clientPageOpened(t)]);
    await clientPageOpened(t);
    expect((await s.timeline()).filter((x) => x === "Opened their client page")).toHaveLength(1);
    await clientPageOpened(t, new Date(Date.now() + 25 * 3600_000));
    expect((await s.timeline()).filter((x) => x === "Opened their client page")).toHaveLength(2);
    expect((await prospectDetail(s.actor, s.id)).portal.openedAt).toBeInstanceOf(Date);
  });

  it("goes out in a message, but never to somebody else's page", async () => {
    const s = await setup();
    const other = await s.add("Other Ltd");
    expect((await messageProspect(s.actor, { prospectId: s.id, ...send, sendAt: null })).status).toBe("sent");
    expect(mail.sent[0].text).toContain(`/client/${await s.token()}`);
    await expect(messageProspect(s.actor, { prospectId: s.id, ...send, body: `Look: ${portalUrl(await s.row(other))}`, sendAt: null })).rejects.toThrow(/somebody else's client page/);
  });
});

describe("an address a visitor typed", () => {
  it("gets no link until somebody says it's theirs", async () => {
    const phone = digits();
    const s = await setup({ email: "", phone });
    const { prospect, isNew } = await s.visitor({ phone, email: "sneaky@else.test" });
    expect([prospect.id, isNew]).toEqual([s.id, false]);
    expect(await s.row()).toMatchObject({ email: "sneaky@else.test", unchecked: ["email"] });
    await s.order("sneaky@else.test");
    expect((await s.page()).orders).toEqual([]);
    await expect(messageProspect(s.actor, { prospectId: s.id, ...send, sendAt: null })).rejects.toThrow(/nobody has said it's theirs/);
    // The same for one that a workflow or a bulk email wrote down.
    const queued = await withSystemTenant({ organizationId: s.organizationId, userId: null }, async (tx) => queueMessage({ tx, actor: { organizationId: s.organizationId, userId: null } } as never, await s.row(), { ...send, source: "workflow" }));
    await processDueMessages();
    expect((await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, (queued as { id: string }).id)))[0]).toMatchObject({ status: "skipped", error: expect.stringMatching(/nobody has said/) });
    expect(mail.sent).toHaveLength(0);
    // Other messages still go.
    expect((await messageProspect(s.actor, { prospectId: s.id, ...send, body: "Hello", sendAt: null })).status).toBe("sent");
    await expect(confirmContact.orThrow(s.actor, { id: s.id, what: "email", value: "older@else.test" })).rejects.toThrow(/changed/);
    await confirmContact.orThrow(s.actor, { id: s.id, what: "email", value: "sneaky@else.test" });
    expect((await s.row()).unchecked).toEqual([]);
    expect((await s.page()).orders).toHaveLength(1);
  });

  it("is marked by the database, and cleared when the team changes it", async () => {
    const s = await setup({ phone: "" });
    const { email } = await s.row();
    await s.visitor({ email: email!, phone: digits() });
    expect((await s.row()).unchecked).toEqual(["phone"]);
    await updateProspect.orThrow(s.actor, { id: s.id, company: "Island HVAC", email: email!, phone: digits() });
    expect((await s.row()).unchecked).toEqual([]);
    // Somebody new typed all of it themselves, so there's nothing of anybody else's on the record.
    expect((await s.visitor({ email: `${rnd()}@new.test`, phone: digits() })).prospect.unchecked).toEqual([]);
  });

  it("stays marked when two records become one", async () => {
    const phone = digits();
    const s = await setup({ email: "", phone });
    await s.visitor({ phone, email: "sneaky@else.test" });
    const keep = await s.add("Island HVAC Ltd", { email: "", phone: "" });
    await mergeProspects.orThrow(s.actor, { keepId: keep, dropId: s.id });
    expect(await s.row(keep)).toMatchObject({ email: "sneaky@else.test", unchecked: ["email"], portalOff: false });
  });

  it("stays off when a record whose page was off goes into another", async () => {
    const s = await setup();
    await setPortalOpen.orThrow(s.actor, { id: s.id, open: false });
    const keep = await s.add("Island HVAC Ltd", { email: "", phone: "" });
    await mergeProspects.orThrow(s.actor, { keepId: keep, dropId: s.id });
    expect((await s.row(keep)).portalOff).toBe(true);
  });
});

describe("asking for the link again", () => {
  const again = (s: { org: { slug: string } }, email: string) => sendPortalAgain(s.org.slug, email);

  it("only writes to an address that had it before and is still theirs", async () => {
    const s = await setup();
    const email = (await s.row()).email!;
    await again(s, email);
    expect(mail.sent).toHaveLength(0);
    await messageProspect(s.actor, { prospectId: s.id, ...send, sendAt: null });
    mail.sent.length = 0;
    await again(s, "nobody@x.test");
    await again(s, "not an email");
    expect(mail.sent).toHaveLength(0);
    await replacePortalLink.orThrow(s.actor, { id: s.id });
    await again(s, email.toUpperCase());
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].text).toContain(`/client/${await s.token()}`);
    // Somebody who doesn't work there any more.
    mail.sent.length = 0;
    await updateProspect.orThrow(s.actor, { id: s.id, company: "Island HVAC", email: "new@x.test", phone: "" });
    await again(s, email);
    expect(mail.sent).toHaveLength(0);
  });

  it("names every page they have, leaves out closed ones, and stops after a few", async () => {
    const s = await setup({ email: "both@x.test" });
    const two = await s.add("Second <Shop>", { email: "both@x.test" });
    const three = await s.add("Closed one", { email: "both@x.test" });
    for (const id of [s.id, two, three]) await messageProspect(s.actor, { prospectId: id, ...send, sendAt: null });
    await setPortalOpen.orThrow(s.actor, { id: three, open: false });
    mail.sent.length = 0;
    await again(s, "both@x.test");
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].text).toContain("Second <Shop>: ");
    expect(mail.sent[0].html).toContain("Second &lt;Shop&gt;");
    expect(mail.sent[0].html).not.toContain("Closed one");
    for (let i = 0; i < 4; i++) await again(s, "both@x.test");
    expect(mail.sent).toHaveLength(3);
  });

  it("knows somebody else at the client too", async () => {
    const s = await setup();
    const email = (await s.row()).email!;
    await messageProspect(s.actor, { prospectId: s.id, ...send, sendAt: null });
    const bo = await savePerson.orThrow(s.actor, { prospectId: s.id, name: "Bo Books", email: "bo@x.test" });
    await makeMain.orThrow(s.actor, { id: bo.id });
    mail.sent.length = 0;
    await again(s, email);
    expect(mail.sent).toHaveLength(1);
    await again(s, "bo@x.test");
    expect(mail.sent).toHaveLength(1);
  });
});

it("the record of changes names what was shared, and keeps the link out", async () => {
  const s = await setup();
  await replacePortalLink.orThrow(s.actor, { id: s.id });
  const titles = await s.timeline();
  expect(titles).toContain("Replaced the link to their client page");
  expect(JSON.stringify(await systemDb().select().from(outboundActivity).where(and(eq(outboundActivity.prospectId, s.id), eq(outboundActivity.kind, "portal"))))).not.toContain("/client/");
});
