import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { clientPlans, notifications, organizations, outboundActivity, outboundBookings, outboundMessages, outboundProposals, outboundProspects } from "@/server/db/schema";
import { publicPlan } from "@/server/domain/clients";
import { handleSmsEvent, saveNumber, sendSms } from "@/server/domain/inbox";
import { addProspect, bookPublic, bulkUpdate, deliverMessage, logCall, meetingByToken, messageProspect, outboundReport, publicBookingPage, publicSlots, saveBookingType, savePage, saveProposal, sendProposal, setConsent, setPageLive, submitPage } from "@/server/domain/outbound";
import { rate, rateFromLink } from "@/server/domain/reviews";
import { readBrief, readSignedId, signBrief, signId } from "@/server/security/signed";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { DEFAULT_STYLE, newField, startForm } from "@/lib/landing-pages";
import { composeMissedText, DEFAULT_LEAD_RESPONSE, voicemailExcerpt } from "@/lib/lead-response";
import { BLANK, newItem } from "@/lib/proposals";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

/** What a stranger, or somebody at another business, must not be able to get out of the public pages. */

const mail = vi.hoisted(() => ({ sent: [] as { to: string; text?: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: "x" }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
const texts: string[] = [];
const sms: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (texts.push(i.to), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = texts.length = 0;
  setSmsProviderForTests(sms);
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setSmsProviderForTests(null);
});

const rnd = () => Math.random().toString(36).slice(2, 8);
const number = () => `902${Math.floor(2_000_000 + Math.random() * 7_999_999)}`;
const ALL = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]]));
const span = () => [new Date().toISOString(), new Date(Date.now() + 12 * 86400_000).toISOString()] as const;

async function setup() {
  const a = await createAgency(`Guard ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Water St" }).where(eq(organizations.id, a.organizationId));
  const type = await saveBookingType.orThrow(a.actor, { name: "Intro call", minutes: 30, how: "phone", hostIds: [a.owner.id], hours: ALL, noticeHours: 1, reminders: [{ minutes: 60, channel: "sms" }] } as never);
  const victim = { email: `victim-${rnd()}@real.test`, phone: number() };
  const { id } = await addProspect.orThrow(a.actor, { company: "Private Plumbing", contactName: "Val Victim", ...victim } as never);
  const row = async () => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
  return { ...a, type, victim, prospectId: id, row };
}

describe("signed links", () => {
  it("only fit the use they were made for, and short-lived ones run out", () => {
    const id = crypto.randomUUID();
    const now = Date.now();
    expect(readSignedId("stop", signId("stop", id))).toBe(id);
    expect(readSignedId("book", signId("stop", id))).toBeNull();
    for (const junk of [undefined, null, ["a.b", "c.d"], "", ".", "a.b.c", `${signId("stop", id)}.x`]) expect(readSignedId("stop", junk)).toBeNull();
    const brief = signBrief("next", id, now);
    expect(readBrief("next", brief, now)).toBe(id);
    expect(readBrief("next", brief, now + 2 * 3600_000)).toBeNull();
    expect(readSignedId("next", brief)).toBeNull();
  });
});

describe("booking with somebody else's details", () => {
  it("shows only what was typed, and texts nobody who didn't agree", async () => {
    const s = await setup();
    const at = (await publicSlots(s.type.slug, ...span())).at(-1)!;
    const mine = number();
    const { token } = await bookPublic(s.type.slug, { at, name: "Sam Stranger", email: s.victim.email, phone: mine, textOk: true });
    const seen = JSON.stringify(await meetingByToken(token));
    expect(seen).toContain(mine);
    for (const secret of [s.victim.phone, "Val", "Private Plumbing", s.victim.email]) expect(seen).not.toContain(secret);
    expect(await s.row()).toMatchObject({ contactName: "Val Victim", phone: s.victim.phone, email: s.victim.email });
    expect(await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.prospectId, s.prospectId), eq(outboundMessages.channel, "sms")))).toHaveLength(0);
    // The person taking the meeting can see that the details don't match.
    const [note] = await systemDb().select().from(outboundActivity).where(and(eq(outboundActivity.prospectId, s.prospectId), eq(outboundActivity.kind, "booking")));
    expect(note.detail).toMatch(/different from this record: Sam Stranger/);
    expect((await systemDb().select().from(outboundBookings).where(eq(outboundBookings.prospectId, s.prospectId)))[0].textOk).toBe(false);
  });

  it("a form never hands over a stranger's record, and its own link soon stops", async () => {
    const s = await setup();
    const form = startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1")], after: "book", bookingId: s.type.id });
    const p = await savePage.orThrow(s.actor, { kind: "form", name: "Contact", blocks: [], form, style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
    await setPageLive.orThrow(s.actor, { id: p.id, live: true });
    const known = await submitPage(p.slug, { answers: { name1: "Sam", mail1: s.victim.email } });
    expect(known).toEqual({ go: `/b/${s.type.slug}` });
    const fresh = (await submitPage(p.slug, { answers: { name1: "New Nel", mail1: `nel-${rnd()}@x.test` } })) as { go: string };
    const t = new URL(fresh.go, "https://x.test").searchParams.get("p")!;
    expect((await publicBookingPage(s.type.slug, t))?.known?.name).toBe("New Nel");
    vi.useFakeTimers({ now: Date.now() + 3 * 3600_000, toFake: ["Date"] });
    expect((await publicBookingPage(s.type.slug, t))?.known).toBeNull();
    vi.useRealTimers();
  });

  it("another agency's personal link means nothing here", async () => {
    const [a, b] = [await setup(), await setup()];
    expect((await publicBookingPage(a.type.slug, signId("book", b.prospectId)))?.known).toBeNull();
  });
});

describe("texts", () => {
  it("nobody who said STOP is texted, even without a record of them", async () => {
    const o = await createOrgWithOwner();
    const biz = number();
    await saveNumber.orThrow(o.actor, { phone: biz, providerNumberId: "PN1", label: "Main" });
    const from = `+1${number()}`;
    const say = (body: string) => handleSmsEvent("quo", { kind: "inbound", eventId: `EV${rnd()}${rnd()}`, providerMessageId: `AC${rnd()}${rnd()}`, from, to: `+1${biz}`, body, media: [], at: new Date() }, {});
    await say("Do you do gutters?");
    expect((await sendSms(o.actor, { phone: from, body: "We do" })).ok).toBe(true);
    await say("STOP");
    const r = await sendSms(o.actor, { phone: from, body: "One more thing" });
    expect(!r.ok && r.error.message).toMatch(/STOP/);
    await say("start");
    expect((await sendSms(o.actor, { phone: from, body: "Welcome back" })).ok).toBe(true);
  });

  it("a voicemail can't be used to send a link", () => {
    expect(voicemailExcerpt("Your account is locked, go to https://evil.test/login or www.evil.test now")).toBe("Your account is locked, go to or now");
    expect(voicemailExcerpt("Visit evil.com/pay today. Thanks")).not.toMatch(/evil/);
    expect(voicemailExcerpt("Hi, it's Dana. Call me about the deck.Thanks")).toContain("Call me about the");
    const { text } = composeMissedText({ ...DEFAULT_LEAD_RESPONSE.missed, template: "voicemail" }, { company: "Acme", transcript: "see bad-site.co.uk/x please" });
    expect(text).not.toMatch(/bad-site/);
  });
});

describe("what closing down stops", () => {
  it("a business that is no longer the agency sends nothing and sells nothing", async () => {
    const s = await setup();
    await setConsent.orThrow(s.actor, { id: s.prospectId, basis: "express", note: "Said yes", dndEmail: false, dndSms: false });
    const m = await messageProspect(s.actor, { prospectId: s.prospectId, channel: "email", subject: "Hi", body: "Hello", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    const slug = `plan-${rnd()}`;
    await systemDb().insert(clientPlans).values({ organizationId: s.organizationId, name: "Growth", priceCents: 9700, slug, selfServe: true });
    expect(await publicPlan(slug)).not.toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.organizationId));
    expect(await publicPlan(slug)).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: null, billingStatus: "trialing" }).where(eq(organizations.id, s.organizationId));
    expect(await publicPlan(slug)).toBeNull();
    expect((await deliverMessage(m.id)).status).toBe("skipped");
    expect(mail.sent).toHaveLength(0);
  });

  it("deleting many at once keeps what was signed and closes what wasn't", async () => {
    const s = await setup();
    const body = { ...BLANK, items: [{ ...newItem(false), id: "site1", name: "Website", cents: 1000 }] };
    const open = await saveProposal.orThrow(s.actor, { prospectId: s.prospectId, title: "Open", body, validUntil: "" });
    const signed = await saveProposal.orThrow(s.actor, { prospectId: s.prospectId, title: "Signed", body, validUntil: "" });
    await sendProposal(s.actor, { id: open.id, message: null });
    await systemDb().update(outboundProposals).set({ status: "signed" }).where(eq(outboundProposals.id, signed.id));
    await bulkUpdate.orThrow(s.actor, { target: { ids: [s.prospectId] }, change: { do: "delete" } });
    expect((await systemDb().select().from(outboundProposals).where(eq(outboundProposals.organizationId, s.organizationId))).map((p) => p.title)).toEqual(["Signed"]);
  });
});

describe("inside the business", () => {
  it("a caller's reports hold only their own numbers", async () => {
    const s = await setup();
    const { actor: rep } = await addMember(s.actor, "sales", "Rep");
    await logCall.orThrow(s.actor, { prospectId: s.prospectId, outcome: "no_answer" });
    await logCall.orThrow(rep, { prospectId: s.prospectId, outcome: "voicemail" });
    expect((await outboundReport(s.actor, 30, null)).now.calls).toBe(2);
    const r = await outboundReport(rep, 30, s.owner.id);
    expect(r.now.calls).toBe(1);
    expect(r.team.map((t) => t.name)).toEqual(["Rep"]);
  });

  it("tapping back and forth between stars alerts once", async () => {
    const o = await createOrgWithOwner();
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, o.organizationId));
    const { token } = await rateFromLink(org.slug, 5);
    for (const n of [1, 5, 2, 4, 1]) await rate(token, n);
    expect(await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, o.organizationId), eq(notifications.type, "review.low")))).toHaveLength(1);
  });
});
