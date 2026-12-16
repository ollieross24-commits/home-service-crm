import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, messages, notifications } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createGroup, getConversation, handleSmsEvent, listChannels, listChatMessages, listConversations, markConversationRead, openDirect, postChat, saveNumber, sendSms, updateConversation } from "@/server/domain/inbox";
import { setSmsProviderForTests, type SmsEvent, type SmsProvider } from "@/server/integrations/sms";
import { parseQuoEvent, signQuoPayloadForTests, verifyQuoSignature } from "@/server/integrations/sms/quo";
import { addMember, createOrgWithOwner } from "../support/factories";
import { createEstimate, getEstimate } from "@/server/domain/estimates";
import { textEstimate } from "@/server/domain/doc-texts";

const rnd = () => String(Math.floor(1000000 + Math.random() * 8999999));
const sent: { to: string; body: string; from: string }[] = [];
const fake: SmsProvider = {
  name: "quo",
  isConfigured: () => true,
  send: async (i) => {
    sent.push({ to: i.to, body: i.body, from: i.from });
    return { providerMessageId: `AC${Math.random().toString(36).slice(2)}`, status: "queued" };
  },
  parseWebhook: () => {
    throw new Error("unused");
  },
};
afterEach(() => setSmsProviderForTests(null));

async function setup() {
  const o = await createOrgWithOwner();
  const biz = `902${rnd()}`;
  const num = await saveNumber.orThrow(o.actor, { phone: biz, providerNumberId: "PNtest", label: "Main" });
  const custPhone = `902${rnd()}`;
  const cust = await createCustomer.orThrow(o.actor, { firstName: "Jane", lastName: "Texter", phone: custPhone });
  return { ...o, biz: `+1${biz}`, numId: num.id, custPhone: `+1${custPhone}`, cust };
}

const inbound = (from: string, to: string, body: string, id = `AC${Math.random().toString(36).slice(2)}`): Extract<SmsEvent, { kind: "inbound" }> => ({
  kind: "inbound",
  eventId: `EV${Math.random().toString(36).slice(2)}`,
  providerMessageId: id,
  from,
  to,
  body,
  media: [],
  at: new Date(),
});

describe("Quo signature", () => {
  const secret = Buffer.from("test-signing-secret").toString("base64");
  it("accepts a correct signature and rejects tampering, wrong keys and stale timestamps", () => {
    const raw = JSON.stringify({ id: "EV1", type: "message.received" });
    const h = signQuoPayloadForTests(raw, secret);
    expect(verifyQuoSignature(raw, h, secret)).toBe(true);
    expect(verifyQuoSignature(raw + " ", h, secret)).toBe(false);
    expect(verifyQuoSignature(raw, h, Buffer.from("other").toString("base64"))).toBe(false);
    expect(verifyQuoSignature(raw, signQuoPayloadForTests(raw, secret, Date.now() - 60 * 60 * 1000), secret)).toBe(false);
    expect(verifyQuoSignature(raw, null, secret)).toBe(false);
    expect(verifyQuoSignature(raw, "garbage", secret)).toBe(false);
  });
  it("parses received and delivered events", () => {
    const r = parseQuoEvent({ id: "EV1", type: "message.received", data: { object: { id: "AC1", from: "+19025550100", to: ["+19025550199"], text: "Hi" } } });
    expect(r).toMatchObject({ kind: "inbound", providerMessageId: "AC1", to: "+19025550199", body: "Hi" });
    expect(parseQuoEvent({ id: "EV2", type: "message.delivered", data: { object: { id: "AC1", from: "x", to: "y" } } })).toMatchObject({ kind: "status", status: "delivered" });
    expect(parseQuoEvent({ id: "EV3", type: "call.recording.completed", data: { object: { id: "x", from: "x", to: "y" } } }).kind).toBe("ignored");
  });
});

describe("SMS inbox", () => {
  it("never reports a text as sent when Quo isn't connected", async () => {
    const o = await setup();
    setSmsProviderForTests({ ...fake, isConfigured: () => false });
    const r = await sendSms(o.actor, { customerId: o.cust.id, body: "Hello!" });
    expect(r.ok && r.data.status).toBe("not_sent");
    const [m] = await systemDb().select().from(messages).where(eq(messages.id, r.ok ? r.data.messageId : ""));
    expect(m.status).toBe("not_sent");
    expect(m.error).toMatch(/Quo isn't connected/);
  });

  it("sends from the business number and threads replies, matching the customer by phone", async () => {
    const o = await setup();
    setSmsProviderForTests(fake);
    const r = await sendSms(o.actor, { customerId: o.cust.id, body: "Your quote is ready" });
    expect(r.ok && r.data.status).toBe("queued");
    expect(sent.at(-1)).toMatchObject({ to: o.custPhone, from: o.biz, body: "Your quote is ready" });
    const convId = r.ok ? r.data.conversationId : "";

    const res = await handleSmsEvent("quo", inbound(o.custPhone, o.biz, "Looks good, book me in"), {});
    expect(res).toBe("received");
    const c = await getConversation(o.actor, convId);
    expect(c.messages.map((m) => m.m.direction)).toEqual(["outbound", "inbound"]);
    expect(c.c.unreadCount).toBe(1);
    expect(c.customer?.id).toBe(o.cust.id);
    const notes = await systemDb().select().from(notifications).where(eq(notifications.organizationId, o.actor.organizationId));
    expect(notes.some((n) => n.type === "sms.received" && n.link === `/inbox/${convId}`)).toBe(true);

    await markConversationRead.orThrow(o.actor, { id: convId });
    expect((await listConversations(o.actor, { filter: "unread" })).length).toBe(0);
  });

  it("delivery receipts update status; duplicate webhooks are processed once", async () => {
    const o = await setup();
    setSmsProviderForTests(fake);
    const r = await sendSms(o.actor, { phone: "902 555 0142", body: "On our way" });
    const [m] = await systemDb().select().from(messages).where(eq(messages.id, r.ok ? r.data.messageId : ""));
    expect(await handleSmsEvent("quo", { kind: "status", eventId: `EV${m.id}`, providerMessageId: m.providerMessageId!, status: "delivered" }, {})).toBe("status_updated");
    const [after] = await systemDb().select().from(messages).where(eq(messages.id, m.id));
    expect(after.status).toBe("delivered");

    const ev = inbound("+19025550142", o.biz, "thanks");
    expect(await handleSmsEvent("quo", ev, {})).toBe("received");
    expect(await handleSmsEvent("quo", ev, {})).toBe("duplicate");
    expect(await handleSmsEvent("quo", { ...ev, eventId: "EV-other-id" }, {})).toBe("duplicate"); // same message id, new event id
    const c = await getConversation(o.actor, r.ok ? r.data.conversationId : "");
    expect(c.messages.filter((x) => x.m.direction === "inbound")).toHaveLength(1);
  });

  it("STOP opts the customer out (sending is then refused) and START opts back in", async () => {
    const o = await setup();
    setSmsProviderForTests(fake);
    expect(await handleSmsEvent("quo", inbound(o.custPhone, o.biz, "STOP"), {})).toBe("opted_out");
    const [c1] = await systemDb().select().from(customers).where(eq(customers.id, o.cust.id));
    expect(c1.smsOptIn).toBe(false);
    const refused = await sendSms(o.actor, { customerId: o.cust.id, body: "Spring special!" });
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error.message).toMatch(/opted out/);
    expect(await handleSmsEvent("quo", inbound(o.custPhone, o.biz, "start"), {})).toBe("opted_in");
    expect((await sendSms(o.actor, { customerId: o.cust.id, body: "Welcome back" })).ok).toBe(true);
  });

  it("texts to an unknown number are ignored and conversations never leak across businesses", async () => {
    const a = await setup();
    const b = await setup();
    expect(await handleSmsEvent("quo", inbound(a.custPhone, "+19029999999", "hello?"), {})).toBe("unknown_number");
    await handleSmsEvent("quo", inbound(a.custPhone, a.biz, "for A"), {});
    expect((await listConversations(a.actor, {})).length).toBe(1);
    expect((await listConversations(b.actor, {})).length).toBe(0);
    const convA = (await listConversations(a.actor, {}))[0].c.id;
    await expect(getConversation(b.actor, convA)).rejects.toThrow(/not found/);
  });

  it("assigning notifies the assignee; technicians without send permission can't reply", async () => {
    const o = await setup();
    setSmsProviderForTests(fake);
    const office = await addMember(o.actor, "office", "Olive Office");
    const tech = await addMember(o.actor, "technician", "Tim Tech");
    await handleSmsEvent("quo", inbound(o.custPhone, o.biz, "What time tomorrow?"), {});
    const conv = (await listConversations(o.actor, {}))[0].c;
    await updateConversation.orThrow(o.actor, { id: conv.id, assignedTo: office.user.id });
    const notes = await systemDb().select().from(notifications).where(eq(notifications.userId, office.user.id));
    expect(notes.some((n) => n.type === "conversation.assigned")).toBe(true);
    expect((await listConversations(office.actor, { filter: "mine" })).length).toBe(1);
    // technicians have inbox.send in the default role; remove it to check enforcement
    const noSend = { ...tech.actor, permissions: tech.actor.permissions.filter((p) => p !== "inbox.send") };
    const r = await sendSms(noSend, { conversationId: conv.id, body: "hi" });
    expect(r.ok).toBe(false);
  });
});

describe("team chat", () => {
  it("general channel, DMs with notifications, private DMs, unread counts", async () => {
    const o = await setup();
    const tech = await addMember(o.actor, "technician", "Cohen Stewart");
    const sales = await addMember(o.actor, "sales", "Sally Rep");
    const chans = await listChannels(o.actor);
    const general = chans.find((c) => c.name === "general")!;
    await postChat.orThrow(o.actor, { channelId: general.id, body: "Rain tomorrow — @Cohen we'll start late" });
    const techNotes = await systemDb().select().from(notifications).where(eq(notifications.userId, tech.user.id));
    expect(techNotes.some((n) => n.type === "chat.message")).toBe(true);
    expect((await listChannels(tech.actor)).find((c) => c.id === general.id)!.unread).toBe(1);
    await listChatMessages(tech.actor, general.id);
    expect((await listChannels(tech.actor)).find((c) => c.id === general.id)!.unread).toBe(0);

    const dm = await openDirect.orThrow(o.actor, { userId: tech.user.id });
    const again = await openDirect.orThrow(tech.actor, { userId: o.actor.userId! });
    expect(again.id).toBe(dm.id);
    await postChat.orThrow(tech.actor, { channelId: dm.id, body: "Truck needs gas" });
    expect((await listChannels(o.actor)).find((c) => c.id === dm.id)?.name).toBe("Cohen Stewart");
    await expect(listChatMessages(sales.actor, dm.id)).rejects.toThrow();
    expect((await listChannels(sales.actor)).some((c) => c.id === dm.id)).toBe(false);
  });
});

describe("team chat groups and shared cards", () => {
  it("a group is private to its members, notifies them, and only carries records the sender can open", async () => {
    const o = await setup();
    const tech = await addMember(o.actor, "technician", "Cohen Stewart");
    const sales = await addMember(o.actor, "sales", "Sally Rep");
    const g = await createGroup.orThrow(o.actor, { name: "Weekend crew", members: [tech.user.id] });
    await postChat.orThrow(o.actor, { channelId: g.id, body: "", card: { kind: "customer", id: o.cust.id } });
    const [m] = (await listChatMessages(tech.actor, g.id)).messages;
    expect(m.m.card).toMatchObject({ kind: "customer", id: o.cust.id });
    const notes = await systemDb().select().from(notifications).where(eq(notifications.userId, tech.user.id));
    expect(notes.some((n) => n.title.endsWith("in Weekend crew") && n.body?.startsWith("Shared "))).toBe(true);
    expect((await listChannels(sales.actor)).some((c) => c.id === g.id)).toBe(false);
    await expect(listChatMessages(sales.actor, g.id)).rejects.toThrow();
    // Technicians can't open estimates, so they can't share one either.
    const est = await createEstimate.orThrow(o.actor, { customerId: o.cust.id, items: [{ serviceId: null, name: "Windows", quantity: 1, unitPriceCents: 1000, taxRateId: null, optional: false, selected: true, durationMinutes: 60 }] } as never);
    expect((await postChat(tech.actor, { channelId: g.id, body: "look", card: { kind: "estimate", id: est.id } })).ok).toBe(false);
    expect((await postChat(o.actor, { channelId: g.id, body: "", card: null })).ok).toBe(false);
  });
});

describe("texting documents", () => {
  const line = { serviceId: null, name: "Window Cleaning", quantity: 1, unitPriceCents: 25000, taxRateId: null, optional: false, selected: true, durationMinutes: 60 };
  it("an estimate is only marked sent when Quo accepted the text", async () => {
    const o = await setup();
    const est = await createEstimate.orThrow(o.actor, { customerId: o.cust.id, items: [line] } as never);
    setSmsProviderForTests({ ...fake, isConfigured: () => false });
    const r1 = await textEstimate(o.actor, est.id);
    expect(r1.ok).toBe(false);
    expect(r1.message).toMatch(/Nothing was sent/);
    expect((await getEstimate(o.actor, est.id)).estimate.status).toBe("draft");
    setSmsProviderForTests(fake);
    const r2 = await textEstimate(o.actor, est.id);
    expect(r2.ok).toBe(true);
    expect(sent.at(-1)?.body).toMatch(/estimate #\d+ .*\/p\/estimate\//);
    expect((await getEstimate(o.actor, est.id)).estimate.status).toBe("sent");
  });
});
