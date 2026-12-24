import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, domainEvents, invoiceItems, invoices, notifications, organizations, outboundDeals, outboundMessages, outboundProposals, outboundProspects, signatures } from "@/server/db/schema";
import { addProspect, copyProposal, declineProposal, deleteProposal, deleteProspect, invoiceProposal, listProposalTemplates, mergeProspects, proposalDetail, proposalOpened, prospectDetail, publicProposal, saveProposal, saveProposalTemplate, sendProposal, setConsent, signProposal, startProposal, withdrawProposal } from "@/server/domain/outbound";
import { signId } from "@/server/security/signed";
import { BLANK, newItem, type ProposalBody } from "@/lib/proposals";
import { createAgency } from "../support/agency";
import { createOrgWithOwner } from "../support/factories";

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
