import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { conversations, domainEvents, organizations, outboundMessages, outboundPeople, outboundProspects } from "@/server/db/schema";
import { addProspect, cancelMessage, deletePerson, dialerQueue, exportProspects, makeMain, mergeProspects, messageProspect, prospectDetail, savePerson, setConsent, setProspectDnc, stopEmails, stopInfo } from "@/server/domain/outbound";
import { audienceSql } from "@/server/domain/outbound/contacts";
import { handleSmsEvent, saveNumber, sendSms } from "@/server/domain/inbox";
import { setSmsProviderForTests, type SmsEvent, type SmsProvider } from "@/server/integrations/sms";
import { createAgency } from "../support/agency";
import { bringIn } from "../support/import";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; text?: string; headers?: Record<string, string> }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
const texts: { to: string }[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (texts.push({ to: i.to }), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => { throw new Error("unused"); } };
const inbound = (from: string, to: string, body: string): SmsEvent => ({ kind: "inbound", eventId: `EV${Math.random()}`, providerMessageId: `AC${Math.random()}`, from: `+1${from}`, to: `+1${to}`, body, media: [], at: new Date() });

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
  texts.length = 0;
  setSmsProviderForTests(fake);
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setSmsProviderForTests(null);
});

async function setup() {
  const a = await createAgency(`People ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const line = `902${rnd()}`;
  await saveNumber.orThrow(a.actor, { phone: line, providerNumberId: "PN1", label: "Main" });
  const add = async (v: Record<string, unknown> = {}) => (await addProspect.orThrow(a.actor, { company: "Harbour Roofing", contactName: "Hana Lee", title: "Owner", phone: `902${rnd()}`, email: `hana${rnd()}@x.test`, ...v } as never)).id;
  const agree = (id: string) => setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes on a call", at: "2026-12-01", dndEmail: false, dndSms: false });
  const person = async (prospectId: string, v: Record<string, unknown> = {}) => {
    const x = { name: "Moe Haddad", title: "Office manager", phone: `902${rnd()}`, email: `moe${rnd()}@x.test`, ...v };
    return { ...x, id: (await savePerson.orThrow(a.actor, { prospectId, ...x } as never)).id };
  };
  return { ...a, line, add, agree, person };
}
const row = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const people = (id: string) => systemDb().select().from(outboundPeople).where(eq(outboundPeople.prospectId, id));

describe("other people at a prospect", () => {
  it("can be added, changed, found and removed", async () => {
    const s = await setup();
    const id = await s.add();
    const moe = await s.person(id);
    await expect(s.person(id, { name: " " })).rejects.toThrow();
    await expect(s.person(id, { phone: "12" })).rejects.toThrow(/10-digit/);
    await savePerson.orThrow(s.actor, { id: moe.id, prospectId: id, name: "Moe H", title: "Manager", phone: moe.phone, email: moe.email });
    expect((await prospectDetail(s.actor, id)).people).toMatchObject([{ name: "Moe H", title: "Manager", phone: moe.phone }]);
    const find = async (q: string) => (await systemDb().select({ id: outboundProspects.id }).from(outboundProspects).where(audienceSql(s.organizationId, { q }))).length;
    expect([await find("Moe H"), await find(moe.phone.slice(-7)), await find(moe.email), await find("Nobody")]).toEqual([1, 1, 1, 0]);
    expect(await exportProspects(s.actor, {})).toContain(`Moe H, Manager, ${moe.phone}, ${moe.email}`);
    const q = (await dialerQueue(s.actor)).find((x) => x.id === id)!;
    expect(q.others).toMatchObject([{ name: "Moe H", phone: moe.phone }]);
    // Their number is taken, for one more prospect and for an import.
    await expect(s.add({ company: "Twin", phone: moe.phone })).rejects.toThrow(/Harbour Roofing already has/);
    expect((await bringIn(s.actor, `Company,Phone\nTwin,${moe.phone}`)).counts).toMatchObject({ added: 0, already: 1 });
    await savePerson.orThrow(s.actor, { id: moe.id, prospectId: id, name: "Moe H", phone: moe.phone, dnc: true });
    expect((await dialerQueue(s.actor)).find((x) => x.id === id)!.others).toEqual([]);
    await deletePerson.orThrow(s.actor, { id: moe.id });
    expect(await people(id)).toHaveLength(0);
  });

  it("switches the main contact, and what each of them agreed to goes with them", async () => {
    const s = await setup();
    const id = await s.add();
    await s.agree(id);
    const hana = await row(id);
    const moe = await s.person(id);
    await makeMain.orThrow(s.actor, { id: moe.id });
    expect(await row(id)).toMatchObject({ contactName: "Moe Haddad", title: "Office manager", phone: moe.phone, email: moe.email, consentBasis: null, dnc: false });
    const [h] = await people(id);
    expect(h).toMatchObject({ name: "Hana Lee", title: "Owner", phone: hana.phone, email: hana.email, consentBasis: "express" });
    // Hana's yes isn't Moe's.
    await expect(messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Hello" })).rejects.toThrow(/Record why/);
    await makeMain.orThrow(s.actor, { id: h.id });
    expect(await row(id)).toMatchObject({ contactName: "Hana Lee", email: hana.email, consentBasis: "express" });
    expect((await prospectDetail(s.actor, id)).timeline.filter((t) => t.kind === "person")).toHaveLength(2);
  });

  it("doesn't switch while a message to the old one waits, and never lifts a do not call", async () => {
    const s = await setup();
    const id = await s.add();
    await s.agree(id);
    const moe = await s.person(id);
    const m = await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Hello", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    await expect(makeMain.orThrow(s.actor, { id: moe.id })).rejects.toThrow(/Hana Lee is still waiting/);
    await cancelMessage.orThrow(s.actor, { id: m.id });
    await setProspectDnc.orThrow(s.actor, { id, dnc: true });
    await makeMain.orThrow(s.actor, { id: moe.id });
    expect((await row(id)).dnc).toBe(true);
    expect((await people(id))[0].dnc).toBe(true);
  });

  it("two switches at once keep everybody", async () => {
    const s = await setup();
    const id = await s.add();
    const [a, b] = [await s.person(id), await s.person(id, { name: "Bea Cole" })];
    await Promise.allSettled([makeMain.orThrow(s.actor, { id: a.id }), makeMain.orThrow(s.actor, { id: b.id })]);
    expect([(await row(id)).contactName, ...(await people(id)).map((e) => e.name)].sort()).toEqual(["Bea Cole", "Hana Lee", "Moe Haddad"]);
  });

  it("keeps both contacts when two prospects are merged, and only their own consent", async () => {
    const s = await setup();
    const [keep, drop] = [await s.add(), await s.add({ contactName: "Moe Haddad", title: null })];
    await s.agree(drop);
    await s.person(drop, { name: "Bea Cole" });
    const was = await row(drop);
    await mergeProspects.orThrow(s.actor, { keepId: keep, dropId: drop });
    const all = await people(keep);
    expect(all.map((e) => e.name).sort()).toEqual(["Bea Cole", "Moe Haddad"]);
    expect(all.find((e) => e.name === "Moe Haddad")).toMatchObject({ phone: was.phone, email: was.email, consentBasis: "express" });
    expect((await row(keep)).consentBasis).toBeNull();
    // Hana has no address: hers stays empty rather than becoming Moe's, and what was written to Moe doesn't go to her.
    const [h, m] = [await s.add({ email: null }), await s.add({ contactName: "Moe Haddad" })];
    await s.agree(h);
    await s.agree(m);
    const w = await messageProspect(s.actor, { prospectId: m, channel: "email", subject: "Hi", body: "Hello Moe", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    await mergeProspects.orThrow(s.actor, { keepId: h, dropId: m });
    expect(await row(h)).toMatchObject({ contactName: "Hana Lee", email: null });
    expect((await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, w.id)))[0].status).toBe("canceled");
    // Nobody can reach the one that's kept, so the other is in front, with their own yes.
    const [n, r] = [await s.add({ contactName: "Nadia", phone: null, email: null }), await s.add({ contactName: "Rui", title: "Partner" })];
    await s.agree(r);
    await mergeProspects.orThrow(s.actor, { keepId: n, dropId: r });
    expect(await row(n)).toMatchObject({ contactName: "Rui", title: "Partner", consentBasis: "express" });
    expect((await people(n)).map((e) => e.name)).toEqual(["Nadia"]);
    // The same person twice is still one.
    const [x, y] = [await s.add({ contactName: "Al", phone: null, email: "al@x.test" }), await s.add({ contactName: "al", email: "AL@x.test" })];
    await mergeProspects.orThrow(s.actor, { keepId: x, dropId: y });
    expect(await people(x)).toHaveLength(0);
  });

  it("stays inside the business", async () => {
    const [s, other] = [await setup(), await setup()];
    const [id, theirs] = [await s.add(), await other.add()];
    const moe = await s.person(id);
    for (const actor of [other.actor, { ...s.actor, permissions: ["leads.view"] } as never]) {
      await expect(savePerson.orThrow(actor, { prospectId: id, name: "X" })).rejects.toThrow();
      await expect(makeMain.orThrow(actor, { id: moe.id })).rejects.toThrow();
      await expect(deletePerson.orThrow(actor, { id: moe.id })).rejects.toThrow();
    }
    // Moved to somebody else's prospect by hand.
    await expect(savePerson.orThrow(other.actor, { id: moe.id, prospectId: theirs, name: "X" })).rejects.toThrow(/Person/);
    expect((await people(id))[0].name).toBe("Moe Haddad");
  });
});

describe("texts and emails with several people", () => {
  it("a text from any of them lands on the prospect, and STOP counts for that person", async () => {
    const s = await setup();
    const id = await s.add();
    await s.agree(id);
    const hana = await row(id);
    const moe = await s.person(id);
    await handleSmsEvent("quo", inbound(moe.phone, s.line, "Can you call me?"), {});
    const [c] = await systemDb().select().from(conversations).where(and(eq(conversations.organizationId, s.organizationId), eq(conversations.contactPhone, `+1${moe.phone}`)));
    expect(c).toMatchObject({ prospectId: id, contactName: "Moe Haddad" });
    const d = await prospectDetail(s.actor, id);
    expect(d.timeline.some((t) => t.title === "Moe Haddad texted")).toBe(true);
    expect(d.people[0].consentBasis).toBe("inquiry");
    expect(await systemDb().select().from(domainEvents).where(and(eq(domainEvents.organizationId, s.organizationId), eq(domainEvents.type, "outbound.replied"), eq(domainEvents.entityId, id)))).toHaveLength(1);
    await handleSmsEvent("quo", inbound(moe.phone, s.line, "STOP"), {});
    expect((await people(id))[0].dndSms).toBe(true);
    expect((await row(id)).dndSms).toBe(false);
    expect((await sendSms(s.actor, { phone: moe.phone, body: "Hi" })).ok).toBe(false);
    expect((await sendSms(s.actor, { phone: hana.phone!, body: "Hi" })).ok).toBe(true);
    // Both have a conversation now, and the prospect shows the main contact's.
    expect((await prospectDetail(s.actor, id)).messages.items.map((i) => i.body)).toEqual(["Hi"]);
    // Typing them in again doesn't undo it.
    const again = await s.person(id, { name: "Moe again", phone: moe.phone });
    expect((await people(id)).find((e) => e.id === again.id)!.dndSms).toBe(true);
    await handleSmsEvent("quo", inbound(moe.phone, s.line, "START"), {});
    expect((await people(id)).every((e) => !e.dndSms)).toBe(true);
  });

  it("a stop link stops the one who got the email, whoever is in front by then", async () => {
    const s = await setup();
    const id = await s.add();
    await s.agree(id);
    const moe = await s.person(id);
    expect((await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Hello" })).status).toBe("sent");
    const token = mail.sent[0].text!.match(/\/stop\/(\S+)/)![1];
    expect(mail.sent[0].headers!["List-Unsubscribe"]).toContain(`${token}/now`);
    await makeMain.orThrow(s.actor, { id: moe.id });
    expect(await stopInfo(token)).toMatchObject({ stopped: false });
    expect(await stopEmails(token)).toBe(true);
    expect((await row(id)).dndEmail).toBe(false);
    expect((await people(id))[0]).toMatchObject({ name: "Hana Lee", dndEmail: true });
    expect(await stopInfo(token)).toMatchObject({ stopped: true });
    // Added again somewhere else, with a yes typed in: the stop still holds.
    const hana = (await people(id))[0];
    const again = await s.add({ company: "Hana's other place", email: hana.email!.toUpperCase() });
    await s.agree(again);
    mail.sent.length = 0;
    expect(await messageProspect(s.actor, { prospectId: again, channel: "email", subject: "Hi", body: "Hello" })).toMatchObject({ status: "skipped", error: expect.stringMatching(/asked not to be emailed/) });
    expect(mail.sent).toHaveLength(0);
    await systemDb().delete(outboundProspects).where(eq(outboundProspects.id, again));
    // Merged into another record: the link still finds them.
    const other = await s.add({ company: "Harbour Roofing Ltd", contactName: "Zed" });
    await mergeProspects.orThrow(s.actor, { keepId: other, dropId: id });
    expect((await people(other)).find((e) => e.name === "Hana Lee")!.dndEmail).toBe(true);
    // Nobody left with the address.
    await systemDb().delete(outboundProspects).where(eq(outboundProspects.id, other));
    expect(await stopInfo(token)).toEqual({ stopped: true, orgName: null });
    expect(await stopEmails("junk")).toBe(false);
  });
});
