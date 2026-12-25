import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { conversations, organizations, outboundEmails, outboundMessages, outboundProspects } from "@/server/db/schema";
import { addProspect, bulkPeople, cancelBulk, cancelMessage, emailLook, followEmailLink, followTriggerLink, listBulk, markOpened, mayMessage, messageProspect, previewBulk, processDueMessages, previewEmail, prospectDetail, saveLink, sendBulk, sendTestEmail, setConsent, setEmailLook, stopEmails, stopInfo, stopUrl } from "@/server/domain/outbound";
import { handleSmsEvent, saveNumber, sendSms } from "@/server/domain/inbox";
import { setSmsProviderForTests, type SmsEvent, type SmsProvider } from "@/server/integrations/sms";
import { emailBodyHtml, fillMessage, linksIn, textingTime } from "@/lib/outbound-messages";
import { longId, readSignedId, shortId, signId } from "@/server/security/signed";
import { createAgency } from "../support/agency";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string; text?: string; headers?: Record<string, string> }[], fail: null as string | null }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: async (m: (typeof mail.sent)[number]) => (mail.fail ? { error: { message: mail.fail } } : (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null })) };
  },
}));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
const texts: { to: string; body: string }[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (texts.push({ to: i.to, body: i.body }), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => { throw new Error("unused"); } };
const inbound = (from: string, to: string, body: string): SmsEvent => ({ kind: "inbound", eventId: `EV${Math.random()}`, providerMessageId: `AC${Math.random()}`, from: `+1${from}`, to: `+1${to}`, body, media: [], at: new Date() });

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
  mail.fail = null;
  texts.length = 0;
  setSmsProviderForTests(fake);
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  setSmsProviderForTests(null);
});

async function setup(address = true) {
  const a = await createAgency(`Agency ${rnd()}`);
  if (address) await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const line = `902${rnd()}`;
  await saveNumber.orThrow(a.actor, { phone: line, providerNumberId: "PN1", label: "Main" });
  const add = async (v: Record<string, unknown> = {}, basis: "express" | "customer" | "published" | null = "express") => {
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", phone: `902${rnd()}`, email: `p${rnd()}@x.test`, contactName: "Dana Smith", ...v } as never);
    if (basis) await setConsent.orThrow(a.actor, { id, basis, note: "Said yes on a call", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  return { ...a, line, add };
}
const row = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const msg = async (id: string) => (await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, id)))[0];

describe("words and timing", () => {
  it("fills in what it knows and names what's missing", () => {
    expect(fillMessage("Hi {{first_name}} at {{ Company }}", { first_name: "Dana", company: "HVAC" })).toEqual({ text: "Hi Dana at HVAC", missing: [] });
    expect(fillMessage("In {{city}} {{custom.trucks}}", { city: " " }).missing).toEqual(["city", "custom.trucks"]);
  });
  it("finds links and never lets markup through", () => {
    expect(linksIn("See https://a.test/x, and (https://b.test). https://a.test/x")).toEqual(["https://a.test/x", "https://b.test"]);
    const html = emailBodyHtml(`<script>x</script> https://a.test/?a=1&b="2`, (u) => u);
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://a.test/?a=1&amp;b="');
  });
  it("texts only between 8 and 9 their time", () => {
    const at = (iso: string) => textingTime("America/Toronto", new Date(iso)).toISOString();
    expect(at("2026-12-01T15:00:00Z")).toBe("2026-12-01T15:00:00.000Z");
    expect(at("2026-12-02T03:00:00Z")).toBe("2026-12-02T14:00:00.000Z");
    expect(at("2026-12-02T10:00:00Z")).toBe("2026-12-02T14:00:00.000Z");
  });
  it("signs links for one use only", () => {
    const id = "0b6f7a52-7a2c-4a59-9d1b-3f0b6a0f7a11";
    expect(longId(shortId(id))).toBe(id);
    const t = signId("stop", id);
    expect(readSignedId("stop", t)).toBe(id);
    expect(readSignedId("booking", t)).toBeNull();
    expect(readSignedId("stop", `${shortId("0b6f7a52-7a2c-4a59-9d1b-3f0b6a0f7a12")}.${t.split(".")[1]}`)).toBeNull();
    expect(readSignedId("stop", `${t}.x`)).toBeNull();
  });
});

describe("one message", () => {
  it("needs a reason to write, and an address on emails", async () => {
    const a = await setup(false);
    const none = await a.add({}, null);
    await expect(messageProspect(a.actor, { prospectId: none, channel: "sms", body: "Hi" })).rejects.toThrow(/Record why/);
    const ok = await a.add();
    await expect(messageProspect(a.actor, { prospectId: ok, channel: "email", subject: "Hi", body: "Hi" })).rejects.toThrow(/mailing address/);
    await expect(messageProspect(a.actor, { prospectId: ok, channel: "sms", body: "In {{city}}?" })).rejects.toThrow(/\{\{city\}\}/);
    expect(texts).toHaveLength(0);
  });

  it("sends an email with a stop link and counts opens and taps", async () => {
    const a = await setup();
    const id = await a.add();
    const r = await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "Hi {{first_name}}", body: "Look: https://example.com/a?b=1" });
    expect(r.status).toBe("sent");
    expect(mail.sent[0]).toMatchObject({ subject: "Hi Dana" });
    expect(mail.sent[0].html).toContain("1 Main St");
    expect(mail.sent[0].html).toContain(`/go/m/${shortId(r.id)}/0`);
    expect(mail.sent[0].headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    await markOpened(r.id);
    expect(await followEmailLink(r.id, 0, true)).toBe("https://example.com/a?b=1");
    expect(await followEmailLink(r.id, 0, true)).toBe("https://example.com/a?b=1");
    expect(await followEmailLink(r.id, 1, true)).toBeNull();
    expect(await msg(r.id)).toMatchObject({ openCount: 1, clickCount: 2 });
    const d = await prospectDetail(a.actor, id);
    expect(d.timeline.filter((t) => t.kind === "click")).toHaveLength(1);
    expect(d.messages.items[0]).toMatchObject({ channel: "email", opened: true, clicked: true });
  });

  it("the stop link ends emails and anything waiting", async () => {
    const a = await setup();
    const id = await a.add({ email: "Same@x.test" });
    const twin = await a.add({ company: "Twin", email: "same@x.test" });
    const later = await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "Later", body: "Hi", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    const token = stopUrl(a.organizationId, (await row(id)).email!).split("/stop/")[1];
    expect(await stopInfo(token)).toMatchObject({ stopped: false });
    expect(await stopEmails(`${token}x`)).toBe(false);
    expect(await stopEmails(token)).toBe(true);
    expect((await row(id)).dndEmail).toBe(true);
    expect((await row(twin)).dndEmail).toBe(true);
    expect((await msg(later.id)).status).toBe("canceled");
    await expect(messageProspect(a.actor, { prospectId: id, channel: "email", subject: "x", body: "y" })).rejects.toThrow(/Asked not to be emailed/);
  });

  it("goes out once at its time, and says so when it fails", async () => {
    const a = await setup();
    const id = await a.add();
    const m = await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "Later", body: "Hi", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    await processDueMessages();
    expect(mail.sent).toHaveLength(0);
    const then = new Date(Date.now() + 2 * 3600_000);
    await Promise.all([processDueMessages(then), processDueMessages(then)]);
    expect(mail.sent.filter((x) => x.subject === "Later")).toHaveLength(1);
    expect((await cancelMessage(a.actor, { id: m.id })).ok).toBe(false);
    mail.fail = "Mailbox full";
    expect(await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "x", body: "y" })).toMatchObject({ status: "failed", error: "Mailbox full" });
    await systemDb().update(outboundMessages).set({ status: "sending" }).where(eq(outboundMessages.id, m.id));
    await processDueMessages(new Date(Date.now() + 20 * 60_000));
    expect((await msg(m.id)).status).toBe("failed");
  });

  it("another business can't message or cancel", async () => {
    const a = await setup();
    const b = await setup();
    const id = await a.add();
    await expect(messageProspect(b.actor, { prospectId: id, channel: "sms", body: "Hi" })).rejects.toThrow();
    const m = await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "x", body: "y", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    expect((await cancelMessage(b.actor, { id: m.id })).ok).toBe(false);
  });
});

describe("texts both ways", () => {
  it("links the conversation, and STOP and START change the prospect", async () => {
    const a = await setup();
    const phone = `902${rnd()}`;
    const id = await a.add({ phone });
    await messageProspect(a.actor, { prospectId: id, channel: "sms", body: "Hi {{first_name}}" });
    expect(texts[0]).toMatchObject({ to: `+1${phone}`, body: "Hi Dana" });
    const [conv] = await systemDb().select().from(conversations).where(eq(conversations.prospectId, id));
    expect(conv.contactName).toBe("Dana Smith");
    await handleSmsEvent("quo", inbound(phone, a.line, "Yes"), {});
    expect((await prospectDetail(a.actor, id)).timeline[0]).toMatchObject({ title: "They texted", body: "Yes" });
    await handleSmsEvent("quo", inbound(phone, a.line, "STOP"), {});
    expect((await row(id)).dndSms).toBe(true);
    const direct = await sendSms(a.actor, { conversationId: conv.id, body: "One more thing" });
    expect(direct.ok).toBe(false);
    await handleSmsEvent("quo", inbound(phone, a.line, "START"), {});
    expect((await row(id)).dndSms).toBe(false);
  });

  it("a text from someone with no consent on file lets a person answer, not a machine", async () => {
    const a = await setup();
    const phone = `902${rnd()}`;
    const id = await a.add({ phone }, null);
    await handleSmsEvent("quo", inbound(phone, a.line, "Do you do websites?"), {});
    const p = await row(id);
    expect(p.consentBasis).toBe("inquiry");
    expect(mayMessage("sms", "manual", p).ok).toBe(true);
    expect(mayMessage("sms", "workflow", p).ok).toBe(false);
  });
});

describe("many at once", () => {
  it("leaves out who can't get it, and can be stopped", async () => {
    const a = await setup();
    const yes = await a.add({ city: "Summerside" });
    const noCity = await a.add({ company: "No City" });
    const none = await a.add({ company: "No consent" }, null);
    const ids = [yes, noCity, none];
    expect(await previewBulk(a.actor, { ids }, "email")).toEqual({ ok: 2, skipped: [{ reason: "No consent recorded", n: 1 }], odd: [] });
    const soon = await sendBulk.orThrow(a.actor, { target: { ids }, name: "News", channel: "email", subject: "News in {{city}}", body: "Hi" });
    expect(soon).toMatchObject({ count: 2, skipped: 1 });
    await processDueMessages();
    expect(mail.sent.map((m) => m.subject)).toEqual(["News in Summerside"]);
    const [b] = await listBulk(a.actor);
    expect(b).toMatchObject({ sent: 1, skipped: 2, waiting: 0 });
    const later = await sendBulk.orThrow(a.actor, { target: { ids }, name: "Later", channel: "sms", body: "Hi", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(await cancelBulk.orThrow(a.actor, { id: later.id })).toEqual({ stopped: 2 });
    const c = await setup();
    expect((await sendBulk(c.actor, { target: { ids }, name: "x", channel: "sms", body: "Hi" })).ok).toBe(false);
  });

  it("goes to some at a time, and shows when the next ones are up", async () => {
    const a = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await a.add());
    const none = await a.add({}, null);
    const go = (batches: object) => sendBulk.orThrow(a.actor, { target: { ids: [...ids, none] }, name: "Slowly", channel: "email", subject: "Hi", body: "Hi", batches } as never);
    await expect(go({ size: 0, every: "1h" })).rejects.toThrow(/at least 1/);
    await expect(go({ size: 5, every: "1s" })).rejects.toThrow();
    const start = Date.now();
    const r = await go({ size: 2, every: "1h", working: false });
    expect(r).toMatchObject({ count: 5, skipped: 1, now: 2 });
    await processDueMessages();
    expect(mail.sent).toHaveLength(2);
    const [b] = await listBulk(a.actor);
    expect(b).toMatchObject({ batches: { size: 2, every: "1h", working: false }, sent: 2, waiting: 3 });
    const hours = (t: string | null) => Math.round((new Date(t!).getTime() - start) / 3600_000);
    expect([hours(b.nextAt), hours(b.lastAt)]).toEqual([1, 2]);
    await processDueMessages(new Date(start + 61 * 60_000));
    expect(mail.sent).toHaveLength(4);
    expect(new Set(mail.sent.map((m) => m.to)).size).toBe(4);
    expect(await cancelBulk.orThrow(a.actor, { id: r.id })).toEqual({ stopped: 1 });
    expect((await listBulk(a.actor))[0]).toMatchObject({ nextAt: null, lastAt: null, waiting: 0 });
  });

  it("won't plan further than a year ahead", async () => {
    const a = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 54; i++) ids.push(await a.add());
    await expect(sendBulk.orThrow(a.actor, { target: { ids }, name: "Forever", channel: "email", subject: "Hi", body: "Hi", batches: { size: 1, every: "7d", working: false } })).rejects.toThrow(/more than a year/);
    expect(await listBulk(a.actor)).toEqual([]);
  });

  it("gives each half its own subject, and counts them apart", async () => {
    const a = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await a.add());
    const none = await a.add({}, null);
    const go = (v: object) => sendBulk.orThrow(a.actor, { target: { ids: [...ids, none] }, name: "Two", channel: "email", subject: "First", subjectB: "Second for {{first_name}}", body: "Hi", ...v });
    await expect(go({ subjectB: " First " })).rejects.toThrow(/the same/);
    await expect(go({ subjectB: "See {{link.nope}}" })).rejects.toThrow(/no trigger link/i);
    await expect(go({ target: { ids: [ids[0]] } })).rejects.toThrow(/at least two/);
    const { id } = await go({});
    await processDueMessages();
    const sent = mail.sent.map((m) => m.subject).sort();
    expect(sent.filter((x) => x === "First")).toHaveLength(3);
    expect(sent.filter((x) => /^Second for (?!\{)/.test(x))).toHaveLength(2);
    const people = await bulkPeople(a.actor, id);
    expect(people.filter((p) => p.variant === "b")).toHaveLength(2);
    expect(people.find((p) => p.prospectId === none)!.variant).toBeNull();
    await markOpened(people.find((p) => p.variant === "b")!.id);
    expect((await listBulk(a.actor))[0]).toMatchObject({ subject: "First", subjectB: "Second for {{first_name}}", sent: 5, sentB: 2, opened: 1, openedB: 1, clickedB: 0 });
    // A text has no subject, so a second one means nothing.
    await go({ channel: "sms" });
    expect((await listBulk(a.actor))[0]).toMatchObject({ channel: "sms", subject: null, subjectB: null, sentB: 0 });
  });

  it("adds who it's from and how to stop, and waits for morning", async () => {
    const a = await setup();
    const id = await a.add();
    await sendBulk.orThrow(a.actor, { target: { ids: [id] }, name: "T", channel: "sms", body: "Hi" });
    const night = new Date("2027-01-05T05:00:00Z");
    await processDueMessages(night);
    expect(texts).toHaveLength(0);
    await processDueMessages(new Date("2027-01-05T14:00:00Z"));
    expect(texts[0].body).toMatch(/^Hi\nAgency \d+\. Reply STOP to opt out\.$/);
  });
});

describe("how emails look", () => {
  const body = "Hi {{first_name}},\n\n[See our prices](https://example.com/p)\n\nBye";
  it("the logo look is for emails that go out by themselves, never for one a person writes", async () => {
    const a = await setup();
    const id = await a.add();
    await systemDb().update(organizations).set({ logoUrl: "https://agency.test/logo.png", branding: { primaryColor: "#123456" } }).where(eq(organizations.id, a.organizationId));
    expect(await emailLook(a.actor)).toEqual({ look: "plain", hasLogo: true });
    await setEmailLook.orThrow(a.actor, { look: "logo" });
    expect((await systemDb().select().from(organizations).where(eq(organizations.id, a.organizationId)))[0].branding).toEqual({ primaryColor: "#123456", emailLook: "logo" });
    const one = await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "Hi", body });
    await sendBulk.orThrow(a.actor, { target: { ids: [id] }, name: "All", channel: "email", subject: "Hi all", body });
    await processDueMessages();
    const [mine, bulk] = mail.sent;
    expect(mine.html).not.toContain("logo.png");
    expect(bulk.html).toContain('src="https://agency.test/logo.png"');
    for (const m of [mine, bulk]) {
      expect(m.html).toMatch(/href="[^"]*\/go\/m\/[^"]*\/0" style="display:inline-block[^"]*">See our prices<\/a>/);
      expect(m.html).toContain("Stop these emails");
      expect(m.html).toContain("1 Main St");
    }
    expect(await followEmailLink(one.id, 0, true)).toBe("https://example.com/p");
    expect((await msg(one.id)).body).toBe("Hi Dana,\n\nSee our prices: https://example.com/p\n\nBye");
  });
  it("won't send a button that leads nowhere", async () => {
    const a = await setup();
    const id = await a.add();
    await expect(messageProspect(a.actor, { prospectId: id, channel: "email", subject: "Hi", body: "[Book](agency.test)" })).rejects.toThrow(/“Book” needs a full web address/);
    // Their own field was meant to hold an address, but holds something else.
    await systemDb().update(outboundProspects).set({ custom: { offer: "ask me" } }).where(eq(outboundProspects.id, id));
    const m = await messageProspect(a.actor, { prospectId: id, channel: "email", subject: "Hi", body: "[Offer]({{custom.offer}})" });
    expect(m).toMatchObject({ status: "skipped", error: "The button “Offer” has no web address for them" });
    expect(mail.sent).toHaveLength(0);
  });
  it("previews for a made-up prospect without touching anyone, and a test goes only to the writer", async () => {
    const a = await setup();
    const p = await previewEmail(a.actor, { subject: "For {{company}}", body: `${body} {{website_report}} {{nope}}`, auto: true, look: "logo" });
    expect(p).toMatchObject({ subject: "For Northside Heating", missing: ["nope"] });
    expect(p.html).toContain("Hi Dana");
    expect(p.html).not.toMatch(/href="(?!#)/);
    expect(p.html).not.toContain("/stop/");
    const r = await sendTestEmail(a.actor, { subject: "Hi", body, auto: false });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ to: r.to, subject: "Test: Hi" });
    expect(mail.sent[0].html).toContain('href="https://example.com/p"');
    expect(mail.sent[0].html).not.toContain("/stop/");
    expect(await systemDb().select().from(outboundMessages).where(eq(outboundMessages.organizationId, a.organizationId))).toHaveLength(0);
    for (let i = 0; i < 9; i++) await sendTestEmail(a.actor, { subject: "Hi", body, auto: false });
    await expect(sendTestEmail(a.actor, { subject: "Hi", body, auto: false })).rejects.toThrow(/10 tests/);
  });
  it("is only for the agency, and only for people who can write", async () => {
    const a = await setup();
    await systemDb().update(organizations).set({ billingStatus: "active" }).where(eq(organizations.id, a.organizationId));
    await expect(previewEmail(a.actor, { body: "x", auto: true })).rejects.toThrow();
    await expect(sendTestEmail(a.actor, { subject: "x", body: "x", auto: true })).rejects.toThrow();
    await expect(setEmailLook.orThrow(a.actor, { look: "logo" })).rejects.toThrow();
    expect(mail.sent).toHaveLength(0);
  });
});

describe("trigger links", () => {
  it("tags whoever taps, and only from this business's messages", async () => {
    const a = await setup();
    const id = await a.add();
    expect((await saveLink(a.actor, { name: "Bad", url: "javascript:alert(1)" })).ok).toBe(false);
    await saveLink.orThrow(a.actor, { name: "Price list", url: "example.com/prices", tag: "warm" });
    await expect(messageProspect(a.actor, { prospectId: id, channel: "sms", body: "{{link.nope}}" })).rejects.toThrow(/no trigger link/);
    const m = await messageProspect(a.actor, { prospectId: id, channel: "sms", body: "Prices: {{link.price_list}}" });
    const code = texts[0].body.match(/\/go\/([^?]+)\?m=/)![1];
    const b = await setup();
    const theirs = await messageProspect(b.actor, { prospectId: await b.add(), channel: "sms", body: "Hi" });
    expect(await followTriggerLink(code, theirs.id, true)).toBe("https://example.com/prices");
    expect((await msg(theirs.id)).clickCount).toBe(0);
    await followTriggerLink(code, m.id, true);
    expect((await row(id)).tags).toEqual(["warm"]);
    expect(await followTriggerLink("nope", null, true)).toBeNull();
  });
});

it("keeps a copy of each email", async () => {
  const a = await setup();
  await messageProspect(a.actor, { prospectId: await a.add(), channel: "email", subject: "Copy", body: "Hi" });
  expect((await systemDb().select().from(outboundEmails).where(eq(outboundEmails.organizationId, a.organizationId)))[0]).toMatchObject({ category: "outbound", status: "sent" });
});
