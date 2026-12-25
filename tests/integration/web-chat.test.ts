import { afterEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { automationRuns, conversations, customers, holidays, leadResponseJobs, leads, messages, notifications, organizations, outboundActivity, outboundProspects } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { getConversation, listConversations, markConversationRead, saveNumber, sendSms } from "@/server/domain/inbox";
import { onNewLead } from "@/server/domain/lead-response";
import { isWebChat, publicChat, readContact, replyToChat, saveWebChat, startChat, visitorReads, visitorWrites } from "@/server/domain/webchat";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { DEFAULT_WEB_CHAT } from "@/lib/web-chat";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const texts: { to: string; body: string }[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (texts.push({ to: i.to, body: i.body }), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
afterEach(() => {
  texts.length = 0;
  setSmsProviderForTests(null);
});

const number = () => `902${Math.floor(2_000_000 + Math.random() * 7_999_999)}`;
const ip = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 255)).join(".")}`;
const ON = { ...DEFAULT_WEB_CHAT, enabled: true };
const orgOf = async (id: string) => (await systemDb().select().from(organizations).where(eq(organizations.id, id)))[0];
const convs = (id: string) => systemDb().select().from(conversations).where(and(eq(conversations.organizationId, id), eq(conversations.channel, "web")));

async function setup(agency = false) {
  const o = agency ? await createAgency(`Chat ${Math.random()}`) : await createOrgWithOwner();
  await saveWebChat.orThrow(o.actor, ON);
  const { slug } = await orgOf(o.organizationId);
  const start = (v: object = {}) => startChat(slug, { name: "Gail Guest", contact: number(), body: "Do you clean gutters?", ...v }, ip());
  return { ...o, slug, start };
}

describe("website chat", () => {
  it("shows nothing until it's switched on, and only an owner's team can switch it", async () => {
    const o = await createOrgWithOwner();
    const { slug } = await orgOf(o.organizationId);
    expect(await publicChat(slug)).toBeNull();
    await expect(startChat(slug, { name: "A", contact: number(), body: "Hi" }, ip())).rejects.toThrow(/not found/i);
    const { actor: tech } = await addMember(o.actor, "technician", "Tess");
    expect((await saveWebChat(tech, ON)).ok).toBe(false);
    await saveWebChat.orThrow(o.actor, ON);
    // Saving leaves the business's other settings alone, and the public view holds nothing private.
    expect(Object.keys((await publicChat(slug))!).sort()).toEqual(["color", "hello", "ink", "name", "side", "slug", "title"]);
    expect(await publicChat({ $ne: 1 })).toBeNull();
  });

  it("greets by the business's hours and holidays", async () => {
    const s = await setup();
    const day = { open: "08:00", close: "17:00" };
    await systemDb().update(organizations).set({ timezone: "America/Halifax", businessHours: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: null, sun: null } }).where(eq(organizations.id, s.organizationId));
    const at = async (iso: string) => (await publicChat(s.slug, new Date(iso)))!.hello;
    expect(await at("2027-03-02T15:00:00Z")).toBe(ON.greeting); // Tuesday 11:00
    expect(await at("2027-03-02T23:00:00Z")).toBe(ON.away);
    expect(await at("2027-03-06T15:00:00Z")).toBe(ON.away); // Saturday
    await systemDb().insert(holidays).values({ organizationId: s.organizationId, date: "2027-03-02", name: "Snow day", closed: true });
    expect(await at("2027-03-02T15:00:00Z")).toBe(ON.away);
  });

  it("goes both ways: lead, one alert, reply, and the visitor sees it", async () => {
    const s = await setup();
    const { key } = await s.start({ page: "https://shop.test/gutters?token=private#x", contact: "Gail@Guest.test" });
    const [c] = await convs(s.organizationId);
    expect(c).toMatchObject({ contactName: "Gail Guest", visitorEmail: "gail@guest.test", visitorPhone: null, visitorPage: "https://shop.test/gutters", unreadCount: 1 });
    expect(c.visitorKey).not.toContain(key);
    const [lead] = await systemDb().select().from(leads).where(eq(leads.id, c.leadId!));
    expect(lead).toMatchObject({ firstName: "Gail", lastName: "Guest", email: "gail@guest.test", utmSource: "website-chat" });
    await visitorWrites(key, "And downspouts?");
    await visitorWrites(key, "It's a bungalow");
    const alerts = () => systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), eq(notifications.type, "chat.received")));
    expect(await alerts()).toHaveLength(1);
    expect(await isWebChat(s.actor, c.id)).toBe(true);
    expect((await replyToChat(s.actor, { conversationId: c.id, body: "Yes, both" })).ok).toBe(true);
    expect((await visitorReads(key, true))!.map((l) => [l.mine, l.body])).toEqual([[true, "Do you clean gutters?"], [true, "And downspouts?"], [true, "It's a bungalow"], [false, "Yes, both"]]);
    await visitorWrites(key, "Great");
    expect(await alerts()).toHaveLength(2);
    await markConversationRead(s.actor, { id: c.id });
    expect((await listConversations(s.actor, { q: "gail@guest" })).map((r) => r.c.id)).toEqual([c.id]);
    expect((await getConversation(s.actor, c.id)).messages).toHaveLength(5);
  });

  it("never sends automatic texts to somebody who only wrote in the chat", async () => {
    const s = await setup();
    setSmsProviderForTests(fake);
    await saveNumber.orThrow(s.actor, { phone: number(), providerNumberId: "PN1", label: "Main" });
    const org = await orgOf(s.organizationId);
    await systemDb().update(organizations).set({ settings: { ...org.settings, leadResponse: { speed: { enabled: true, delayMinutes: 0, message: "Got it" } } } }).where(eq(organizations.id, s.organizationId));
    await s.start();
    const [c] = await convs(s.organizationId);
    await onNewLead({ organizationId: s.organizationId, entityId: c.leadId, occurredAt: new Date(), actorUserId: null });
    expect(await systemDb().select().from(leadResponseJobs).where(eq(leadResponseJobs.organizationId, s.organizationId))).toHaveLength(0);
    expect(await systemDb().select().from(automationRuns).where(eq(automationRuns.organizationId, s.organizationId))).toHaveLength(0);
    // Even when asked to, a reply is only texted if they said yes to that.
    const r = await replyToChat(s.actor, { conversationId: c.id, body: "Hello", alsoText: true });
    expect(r.ok && r.data.text).toBeNull();
    expect(texts).toHaveLength(0);
  });

  it("texts the reply too when they asked for that", async () => {
    const s = await setup();
    const phone = number();
    await s.start({ contact: phone, textOk: true });
    const [c] = await convs(s.organizationId);
    const off = await replyToChat(s.actor, { conversationId: c.id, body: "One", alsoText: true });
    expect(off.ok && off.data.text).toMatchObject({ ok: false, note: expect.stringMatching(/in the chat, but the text didn't go/) });
    setSmsProviderForTests(fake);
    await saveNumber.orThrow(s.actor, { phone: number(), providerNumberId: "PN1", label: "Main" });
    const r = await replyToChat(s.actor, { conversationId: c.id, body: "Two", alsoText: true });
    expect(r.ok && r.data.text?.ok).toBe(true);
    expect(texts).toEqual([{ to: `+1${phone}`, body: `${(await orgOf(s.organizationId)).name}: Two` }]);
    // The chat itself has no phone number to text.
    const direct = await sendSms(s.actor, { conversationId: c.id, body: "x" });
    expect(!direct.ok && direct.error.message).toMatch(/website chat/);
  });

  it("a visitor sees only their own chat, and typing a customer's number shows them nothing", async () => {
    const [a, b] = [await setup(), await setup()];
    const phone = number();
    const { id } = await createCustomer.orThrow(a.actor, { firstName: "Real", lastName: "Customer", phone } as never);
    const one = await a.start({ contact: phone, name: "Not <b>Them</b> https://evil.test" });
    const two = await a.start();
    const [c] = (await convs(a.organizationId)).filter((x) => x.visitorPhone === phone);
    expect(c).toMatchObject({ customerId: id, leadId: null });
    expect(c.contactName).not.toMatch(/Real|evil|</);
    const [cust] = await systemDb().select().from(customers).where(eq(customers.id, id));
    expect(cust.displayName).toBe("Real Customer");
    expect(JSON.stringify(await visitorReads(one.key, false))).not.toMatch(/Real/);
    expect(await visitorReads(two.key, false)).toHaveLength(1);
    for (const junk of [undefined, null, "", "x", c.id, c.visitorKey, { key: one.key }, [one.key], "a".repeat(43)]) expect(await visitorReads(junk, true)).toBeNull();
    // The other business can't read it or answer it.
    expect(await isWebChat(b.actor, c.id)).toBe(false);
    expect((await replyToChat(b.actor, { conversationId: c.id, body: "hi" })).ok).toBe(false);
    await expect(getConversation(b.actor, c.id)).rejects.toThrow();
  });

  it("stops when the chat is switched off or the business is suspended", async () => {
    const s = await setup();
    const { key } = await s.start();
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.organizationId));
    expect(await visitorReads(key, true)).toBeNull();
    expect(await publicChat(s.slug)).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: null }).where(eq(organizations.id, s.organizationId));
    expect(await visitorReads(key, true)).toHaveLength(1);
    await saveWebChat.orThrow(s.actor, { ...ON, enabled: false });
    await expect(visitorWrites(key, "Still there?")).rejects.toThrow(/not found/i);
  });

  it("checks what's typed, and limits how much one visitor can send", async () => {
    const s = await setup();
    await expect(s.start({ contact: "12345" })).rejects.toMatchObject({ fieldErrors: { contact: [expect.stringMatching(/10-digit/)] } });
    await expect(s.start({ name: "https://evil.test", body: " " })).rejects.toMatchObject({ fieldErrors: { name: ["Enter your name"], body: ["Write a message"] } });
    await expect(s.start({ body: "x".repeat(1501) })).rejects.toMatchObject({ fieldErrors: { body: [expect.stringMatching(/1,500/)] } });
    expect(readContact("(902) 555-0142")).toEqual({ email: null, phone: "9025550142" });
    expect(readContact("call me maybe")).toBeNull();
    const from = ip();
    const go = () => startChat(s.slug, { name: "Bo", contact: number(), body: "Hi" }, from);
    const first = await go();
    for (let i = 0; i < 4; i++) await go();
    await expect(go()).rejects.toThrow(/lot of messages/);
    for (let i = 0; i < 15; i++) await visitorWrites(first.key, `line ${i}`);
    await expect(visitorWrites(first.key, "one more")).rejects.toThrow(/lot of messages/);
  });

  it("the agency's visitors become prospects, not leads", async () => {
    const s = await setup(true);
    const email = `${Math.random().toString(36).slice(2)}@shop.test`;
    await s.start({ contact: email });
    const [c] = await convs(s.organizationId);
    expect(c.leadId).toBeNull();
    expect((await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, c.prospectId!)))[0]).toMatchObject({ contactName: "Gail Guest", email, source: "Website chat", consentBasis: "inquiry" });
    expect(await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, c.prospectId!))).toEqual([expect.objectContaining({ title: "Wrote in the website chat", link: `/inbox/${c.id}` })]);
    expect(await systemDb().select().from(messages).where(eq(messages.conversationId, c.id))).toHaveLength(1);
  });
});
