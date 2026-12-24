import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { conversations, memberships, organizations, outboundGoals, outboundMessages, outboundProspects, outboundReplies } from "@/server/db/schema";
import { addProspect, bulkUpdate, listProspects, logCall, logReply, mergeProspects, messageProspect, nothingToAnswer, outboundHome, processDueMessages, saveGoals, savePerson, setConsent, setProspectDnc, setProspectStage, stopEmails, stopUrl } from "@/server/domain/outbound";
import { handleSmsEvent, saveNumber, sendSms, updateConversation } from "@/server/domain/inbox";
import { replyToChat, saveWebChat, startChat, visitorWrites } from "@/server/domain/webchat";
import { visitorCtx } from "@/server/domain/outbound/gate";
import { DEFAULT_WEB_CHAT } from "@/lib/web-chat";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ fail: false }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async () => (mail.fail ? { data: null, error: { message: "no" } } : { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
let down = false;
const fake: SmsProvider = {
  name: "quo", isConfigured: () => true,
  send: async () => {
    if (down) throw new Error("Quo is down");
    return { providerMessageId: `AC${Math.random()}`, status: "queued" };
  },
  parseWebhook: () => { throw new Error("unused"); },
} as unknown as SmsProvider;

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.fail = down = false;
  setSmsProviderForTests(fake);
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setSmsProviderForTests(null);
});

async function setup() {
  const a = await createAgency(`Waiting ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const line = `902${rnd()}`;
  await saveNumber.orThrow(a.actor, { phone: line, providerNumberId: "PN1", label: "Main" });
  const add = async (v: Record<string, unknown> = {}) => {
    const x = { company: "Harbour Roofing", contactName: "Hana Lee", phone: `902${rnd()}`, email: `hana${rnd()}@x.test`, ...v };
    const { id } = await addProspect.orThrow(a.actor, x as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes on a call", at: "2026-12-01", dndEmail: false, dndSms: false });
    return { ...x, id };
  };
  const texts = (from: string, body: string) => handleSmsEvent("quo", { kind: "inbound", eventId: `EV${Math.random()}`, providerMessageId: `AC${Math.random()}`, from: `+1${from}`, to: `+1${line}`, body, media: [], at: new Date() } as never, {});
  return { ...a, line, add, texts };
}
const since = async (id: string) => (await systemDb().select({ w: outboundProspects.waitingSince }).from(outboundProspects).where(eq(outboundProspects.id, id)))[0]?.w ?? null;
const back = (id: string, minutes: number) => systemDb().update(outboundProspects).set({ waitingSince: new Date(Date.now() - minutes * 60_000) }).where(eq(outboundProspects.id, id));

describe("waiting for an answer", () => {
  it("starts with a text and ends with a person's text, from the prospect or the inbox", async () => {
    const s = await setup();
    const p = await s.add();
    expect((await outboundHome(s.actor)).waiting).toEqual({ total: 0, people: [] });
    await s.texts(p.phone, "How much is it?");
    const first = await since(p.id);
    expect(first).not.toBeNull();
    // Asking again doesn't put them at the back of the line, and their last words are what's shown.
    await s.texts(p.phone, "Hello??");
    expect(await since(p.id)).toEqual(first);
    expect((await outboundHome(s.actor)).waiting).toMatchObject({ total: 1, people: [{ id: p.id, company: "Harbour Roofing", who: "Hana Lee", words: "Hello??", channel: "sms" }] });
    // One that doesn't go out isn't an answer.
    down = true;
    expect((await messageProspect(s.actor, { prospectId: p.id, channel: "sms", body: "$200" } as never)).status).toBe("failed");
    expect(await since(p.id)).not.toBeNull();
    const [c] = await systemDb().select().from(conversations).where(eq(conversations.prospectId, p.id));
    await sendSms(s.actor, { conversationId: c.id, body: "$200" } as never);
    expect(await since(p.id)).not.toBeNull();
    down = false;
    expect((await messageProspect(s.actor, { prospectId: p.id, channel: "sms", body: "$200" } as never)).status).toBe("sent");
    expect(await since(p.id)).toBeNull();
    await s.texts(p.phone, "And gutters?");
    await sendSms(s.actor, { conversationId: c.id, body: "$90" } as never);
    expect(await since(p.id)).toBeNull();
    // Closing the conversation says it's dealt with.
    await s.texts(p.phone, "Thanks!");
    await updateConversation.orThrow(s.actor, { id: c.id, assignedTo: null });
    expect(await since(p.id)).not.toBeNull();
    await updateConversation.orThrow(s.actor, { id: c.id, status: "closed" });
    expect(await since(p.id)).toBeNull();
  });

  it("isn't ended by an automatic message", async () => {
    const s = await setup();
    const p = await s.add();
    await s.texts(p.phone, "Can you call?");
    await withSystemTenant({ organizationId: s.organizationId, userId: null }, async (tx) => {
      const { queueMessage, getProspect } = await import("@/server/domain/outbound");
      await queueMessage(visitorCtx(tx, s.organizationId), await getProspect(tx, s.actor, p.id), { channel: "email", subject: "Hi", body: "Our newsletter", source: "workflow" });
    });
    await processDueMessages();
    expect((await systemDb().select({ s: outboundMessages.status }).from(outboundMessages).where(eq(outboundMessages.prospectId, p.id)))[0].s).toBe("sent");
    expect(await since(p.id)).not.toBeNull();
    // Neither is a text another part of Squall sends to that number.
    await sendSms(s.actor, { phone: p.phone, body: "Your code", category: "automation" } as never);
    expect(await since(p.id)).not.toBeNull();
  });

  it("knows an answer written earlier doesn't cover what they wrote since", async () => {
    const s = await setup();
    const p = await s.add();
    await s.texts(p.phone, "First question");
    const { id } = await writeToLater(s, p.id);
    await s.texts(p.phone, "Second question");
    const [c] = await systemDb().select().from(conversations).where(eq(conversations.prospectId, p.id));
    await systemDb().update(outboundMessages).set({ sendAt: new Date(Date.now() - 1000) }).where(eq(outboundMessages.id, id));
    const before = await since(p.id);
    await processDueMessages();
    const now = await since(p.id);
    expect(now!.getTime()).toBeGreaterThan(before!.getTime());
    expect(c.lastMessagePreview).toBe("Second question");
  });
  const writeToLater = async (s: Awaited<ReturnType<typeof setup>>, prospectId: string) =>
    messageProspect(s.actor, { prospectId, channel: "email", subject: "Your question", body: "Answer to the first", sendAt: new Date(Date.now() + 3600_000).toISOString() } as never);

  it("ends with a call that reaches them, no deal, do not call or the button", async () => {
    const s = await setup();
    const p = await s.add();
    const wait = async () => (await s.texts(p.phone, "Hi"), expect(await since(p.id)).not.toBeNull());
    await wait();
    await logCall.orThrow(s.actor, { prospectId: p.id, outcome: "no_answer" } as never);
    expect(await since(p.id)).not.toBeNull();
    await logCall.orThrow(s.actor, { prospectId: p.id, outcome: "callback" } as never);
    expect(await since(p.id)).toBeNull();
    await wait();
    await nothingToAnswer.orThrow(s.actor, { id: p.id });
    expect(await since(p.id)).toBeNull();
    await wait();
    await setProspectStage.orThrow(s.actor, { id: p.id, stage: "lost" } as never);
    expect(await since(p.id)).toBeNull();
    // Somebody who said no and writes again is worth seeing.
    await wait();
    await setProspectDnc.orThrow(s.actor, { id: p.id, dnc: true });
    expect(await since(p.id)).toBeNull();
    await wait();
    await bulkUpdate.orThrow(s.actor, { target: { ids: [p.id] }, change: { do: "dnc" } });
    expect(await since(p.id)).toBeNull();
  });

  it("covers emails, and leaves out people who asked to stop", async () => {
    const s = await setup();
    const p = await s.add();
    await logReply.orThrow(s.actor, { prospectId: p.id, body: "Tell me more" });
    expect((await outboundHome(s.actor)).waiting.people[0]).toMatchObject({ channel: "email", words: "Tell me more", who: "Hana Lee" });
    // Already answered from their own mailbox.
    await logReply.orThrow(s.actor, { prospectId: p.id, body: "Great, thanks", answered: true });
    expect(await since(p.id)).toBeNull();
    await logReply.orThrow(s.actor, { prospectId: p.id });
    mail.fail = true;
    await messageProspect(s.actor, { prospectId: p.id, channel: "email", subject: "Hi", body: "Sure" } as never);
    expect(await since(p.id)).not.toBeNull();
    mail.fail = false;
    await messageProspect(s.actor, { prospectId: p.id, channel: "email", subject: "Hi", body: "Sure" } as never);
    expect(await since(p.id)).toBeNull();
    await logReply.orThrow(s.actor, { prospectId: p.id, body: "Remove me" });
    await stopEmails(stopUrl(s.organizationId, p.email).split("/stop/")[1]);
    expect(await since(p.id)).toBeNull();
    await s.texts(p.phone, "Wait");
    await s.texts(p.phone, "STOP");
    expect(await since(p.id)).toBeNull();
    await s.texts(p.phone, "START");
    expect(await since(p.id)).toBeNull();
    // Stopping one way doesn't lose a question they asked another way.
    const q = await s.add();
    await s.texts(q.phone, "How much?");
    await logReply.orThrow(s.actor, { prospectId: q.id, body: "Take me off the list" });
    await stopEmails(stopUrl(s.organizationId, q.email).split("/stop/")[1]);
    expect(await since(q.id)).not.toBeNull();
    await s.texts(q.phone, "STOP");
    expect(await since(q.id)).not.toBeNull();
    const r = await s.add();
    await s.texts(r.phone, "Who is this?");
    await s.texts(r.phone, "STOP");
    expect(await since(r.id)).toBeNull();
  });

  it("says when it isn't sure who wrote", async () => {
    const s = await setup();
    const p = await s.add();
    const reply = async (v: object) => {
      await systemDb().delete(outboundReplies).where(eq(outboundReplies.prospectId, p.id));
      await systemDb().insert(outboundReplies).values({ organizationId: s.organizationId, prospectId: p.id, body: "Send the deposit here", ...v });
      return (await outboundHome(s.actor)).waiting.people[0].who;
    };
    await back(p.id, 1);
    expect(await reply({ fromEmail: p.email, fromName: "Hana Lee" })).toBe("Hana Lee");
    expect(await reply({ fromEmail: p.email, fromName: "Hana Lee", doubtful: true })).toBe("Hana Lee, sender not confirmed");
    expect(await reply({ fromEmail: "someone@else.test", fromName: "Hana Lee" })).toBe("someone@else.test");
    // An out of office note or our own answer isn't something they wrote.
    await systemDb().insert(outboundReplies).values([{ organizationId: s.organizationId, prospectId: p.id, body: "I'm away", automatic: true }, { organizationId: s.organizationId, prospectId: p.id, body: "Ours", mine: true }]);
    expect((await outboundHome(s.actor)).waiting.people[0].words).toBe("Send the deposit here");
  });

  it("covers other people at a prospect, and everybody with the same number", async () => {
    const s = await setup();
    const p = await s.add();
    const moe = `902${rnd()}`;
    await savePerson.orThrow(s.actor, { prospectId: p.id, name: "Moe Haddad", title: "", phone: moe, email: "" } as never);
    const twin = await s.add({ company: "Harbour Siding" });
    await systemDb().update(outboundProspects).set({ phone: moe }).where(eq(outboundProspects.id, twin.id));
    await s.texts(moe, "Is this for me?");
    expect([await since(p.id), await since(twin.id)].map(Boolean)).toEqual([true, true]);
    await sendSms(s.actor, { phone: moe, body: "Yes" } as never);
    expect([await since(p.id), await since(twin.id)]).toEqual([null, null]);
  });

  it("covers the website chat", async () => {
    const s = await setup();
    await saveWebChat.orThrow(s.actor, { ...DEFAULT_WEB_CHAT, enabled: true } as never);
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, s.organizationId));
    const { key } = await startChat(org.slug, { name: "Gail Guest", contact: `902${rnd()}`, body: "Do you do SEO?" }, `10.0.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`);
    const w = (await outboundHome(s.actor)).waiting;
    expect(w).toMatchObject({ total: 1, people: [{ channel: "web", words: "Do you do SEO?", who: "Gail Guest" }] });
    await replyToChat(s.actor, { conversationId: w.people[0].conversationId!, body: "We do" });
    expect(await since(w.people[0].id)).toBeNull();
    await visitorWrites(key, "How much?");
    expect(await since(w.people[0].id)).not.toBeNull();
  });

  it("puts the longest wait first, can be filtered on, and survives a merge", async () => {
    const s = await setup();
    const [a, b, c] = [await s.add({ company: "A" }), await s.add({ company: "B" }), await s.add({ company: "C" })];
    await s.texts(a.phone, "a");
    await s.texts(b.phone, "b");
    await back(b.id, 90);
    expect((await outboundHome(s.actor)).waiting.people.map((p) => p.company)).toEqual(["B", "A"]);
    const by = async (op: string) => (await listProspects(s.actor, { rules: [{ field: "waiting", op, value: "" }] })).rows.map((r) => r.company).sort();
    expect([await by("yes"), await by("no"), await by("is")]).toEqual([["A", "B"], ["C"], []]);
    const older = await since(b.id);
    await mergeProspects.orThrow(s.actor, { keepId: a.id, dropId: b.id });
    expect(await since(a.id)).toEqual(older);
    // The last words of both are still found.
    expect((await outboundHome(s.actor)).waiting).toMatchObject({ total: 1, people: [{ company: "A", words: "b" }] });
    await mergeProspects.orThrow(s.actor, { keepId: c.id, dropId: a.id });
    expect(await since(c.id)).toEqual(older);
  });

  it("belongs to one business, and only people who may change prospects can say done", async () => {
    const s = await setup();
    const other = await setup();
    const p = await s.add();
    await s.texts(p.phone, "Hi");
    expect((await nothingToAnswer(other.actor, { id: p.id })).ok).toBe(false);
    const { actor: tech } = await addMember(s.actor, "technician", "Tess");
    expect((await nothingToAnswer(tech, { id: p.id })).ok).toBe(false);
    expect(await since(p.id)).not.toBeNull();
    expect((await outboundHome(other.actor)).waiting.total).toBe(0);
    const plain = await createOrgWithOwner();
    expect((await nothingToAnswer(plain.actor, { id: p.id })).ok).toBe(false);
  });
});

describe("goals", () => {
  it("are saved, changed and cleared, and shown next to what people did", async () => {
    const s = await setup();
    const { actor: rep } = await addMember(s.actor, "sales", "Rae Rep");
    const p = await s.add();
    await logCall.orThrow(rep, { prospectId: p.id, outcome: "voicemail" } as never);
    await logCall.orThrow(rep, { prospectId: p.id, outcome: "meeting", monthly: "500" } as never);
    await setProspectStage.orThrow(rep, { id: p.id, stage: "won" } as never);
    await systemDb().execute(`update outbound_deals set owner_id = '${rep.userId}' where prospect_id = '${p.id}'` as never);
    const row = (userId: string, v = {}) => ({ userId, dials: "", meetings: "", monthly: "", ...v });
    await saveGoals.orThrow(s.actor, { goals: [row(rep.userId!, { dials: "100", meetings: "5", monthly: "$5,000" }), row(s.actor.userId!, { dials: "20" })] });
    const h = await outboundHome(s.actor);
    expect(h.team).toEqual([
      { id: rep.userId, name: "Rae Rep", dials: 2, connects: 1, meetings: 1, monthlyCents: 50000, goal: { dials: 100, meetings: 5, monthlyCents: 500000 } },
      { id: s.actor.userId, name: "Agency Owner", dials: 0, connects: 0, meetings: 0, monthlyCents: 0, goal: { dials: 20, meetings: 0, monthlyCents: 0 } },
    ]);
    expect(h.goals).toHaveLength(2);
    // A caller sees everybody's dials like before, but only their own money, and can't set goals.
    const own = await outboundHome(rep);
    expect(own.goals).toBeNull();
    expect(own.team.map((t) => [t.name, t.monthlyCents])).toEqual([["Rae Rep", 50000], ["Agency Owner", null]]);
    expect((await saveGoals(rep, { goals: [row(rep.userId!, { dials: "1" })] })).ok).toBe(false);
    await saveGoals.orThrow(s.actor, { goals: [row(rep.userId!), row(s.actor.userId!, { dials: 30 })] });
    const left = await systemDb().select().from(outboundGoals).where(eq(outboundGoals.organizationId, s.organizationId));
    expect(left.map((g) => [g.userId, g.dials])).toEqual([[s.actor.userId, 30]]);
  });

  it("only take whole numbers and people who work here", async () => {
    const s = await setup();
    const other = await setup();
    const save = async (v: object) => (await saveGoals(s.actor, { goals: [{ userId: s.actor.userId!, dials: "", meetings: "", monthly: "", ...v }] })).ok;
    for (const bad of [{ dials: "-1" }, { dials: "1.5" }, { dials: "10001" }, { dials: "1e9" }, { meetings: "x" }, { monthly: "-5" }, { monthly: "99999999999" }, { userId: other.actor.userId }, { userId: "x" }]) expect(await save(bad), JSON.stringify(bad)).toBe(false);
    expect((await saveGoals(s.actor, { goals: [1, 2].map(() => ({ userId: s.actor.userId!, dials: 1, meetings: 0, monthly: 0 })) })).ok).toBe(false);
    expect((await saveGoals((await createOrgWithOwner()).actor, { goals: [{ userId: s.actor.userId!, dials: 1, meetings: 0, monthly: 0 }] })).ok).toBe(false);
    const { actor: rep } = await addMember(s.actor, "sales", "Rae Rep");
    await saveGoals.orThrow(s.actor, { goals: [{ userId: rep.userId!, dials: 9, meetings: 0, monthly: 0 }] });
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.userId, rep.userId!), eq(memberships.organizationId, s.organizationId)));
    expect((await outboundHome(s.actor)).team).toEqual([]);
    expect((await saveGoals(s.actor, { goals: [{ userId: rep.userId!, dials: 9, meetings: 0, monthly: 0 }] })).ok).toBe(false);
  });
});
