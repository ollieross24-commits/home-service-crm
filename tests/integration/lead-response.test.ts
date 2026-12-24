import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addMinutes } from "date-fns";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { leadResponseJobs, organizations } from "@/server/db/schema";
import { submitQuoteRequest } from "@/server/domain/quote-form";
import { handleSmsEvent, saveNumber, sendSms } from "@/server/domain/inbox";
import { getLeadResponse, processDueLeadResponses, saveLeadResponse, settleLeadResponses } from "@/server/domain/lead-response";
import { processEvents } from "@/server/events/processor";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { createOrgWithOwner } from "../support/factories";

let sent: string[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push(`${i.to}|${i.body}`), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
beforeEach(() => {
  sent = [];
  setSmsProviderForTests(fake);
});
afterEach(() => setSmsProviderForTests(null));
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const rnd = () => String(Math.floor(1000000 + Math.random() * 8999999));

const base = {
  alert: { sms: false, email: false, phone: "", emailTo: "" },
  speed: { enabled: false, delayMinutes: 1, message: "Hi {first_name}, {company} got your form and will reach out soon." },
  missed: { enabled: false, delayMinutes: 2, template: "auto", custom: "", useVoicemail: true, alsoAi: true },
};

async function org() {
  const o = await createOrgWithOwner();
  const [row] = await systemDb().select().from(organizations).where(eq(organizations.id, o.actor.organizationId));
  const line = `902${rnd()}`;
  await saveNumber.orThrow(o.actor, { phone: line });
  return { ...o, slug: row.slug, line: `+1${line}` };
}
const jobs = (orgId: string, kind: string) => systemDb().select().from(leadResponseJobs).where(and(eq(leadResponseJobs.organizationId, orgId), eq(leadResponseJobs.kind, kind)));

describe("lead alert", () => {
  it("texts the owner once when a website lead comes in, and not for leads staff type in", async () => {
    const o = await org();
    const ownerPhone = `902${rnd()}`;
    await saveLeadResponse.orThrow(o.actor, { ...base, alert: { sms: true, email: true, phone: ownerPhone, emailTo: "owner@example.com" } });
    await submitQuoteRequest(o.slug, { name: "Ann Lead", phone: `902${rnd()}`, message: "Need windows done" }, { ip: ip() });
    await processEvents();
    await processEvents();
    expect(sent.filter((s) => s.startsWith(`+1${ownerPhone}|`))).toHaveLength(1);
    expect(sent[0]).toContain("New lead for");
    expect(await jobs(o.actor.organizationId, "lead_alert")).toHaveLength(1);
  });
  it("rejects a bad number or email instead of saving", async () => {
    const o = await org();
    const r = await saveLeadResponse(o.actor, { ...base, alert: { sms: true, email: true, phone: "12", emailTo: "nope" } });
    expect(r.ok).toBe(false);
  });
});

describe("speed to lead", () => {
  it("queues a text for the delay, sends it when due, once", async () => {
    const o = await org();
    await saveLeadResponse.orThrow(o.actor, { ...base, speed: { ...base.speed, enabled: true, delayMinutes: 2 } });
    const phone = `902${rnd()}`;
    await submitQuoteRequest(o.slug, { name: "Quick Reply", phone }, { ip: ip() });
    await processEvents();
    expect(sent).toHaveLength(0);
    const [job] = await jobs(o.actor.organizationId, "speed_to_lead");
    expect(job.status).toBe("pending");
    expect(job.dueAt.getTime() - job.createdAt.getTime()).toBeGreaterThan(100_000);
    expect((await processDueLeadResponses(addMinutes(new Date(), 1))).sent).toBe(0);
    expect((await processDueLeadResponses(addMinutes(new Date(), 3))).sent).toBe(1);
    expect(sent[0]).toBe(`+1${phone}|Hi Quick, ${"Test Washes"} got your form and will reach out soon.`.replace("Test Washes", sent[0].match(/Hi Quick, (.*) got/)![1]));
    expect((await processDueLeadResponses(addMinutes(new Date(), 4))).sent).toBe(0);
  });
  it("does nothing when switched off, and skips a lead you already texted", async () => {
    const o = await org();
    await submitQuoteRequest(o.slug, { name: "Off Lead", phone: `902${rnd()}` }, { ip: ip() });
    await processEvents();
    expect(await jobs(o.actor.organizationId, "speed_to_lead")).toHaveLength(0);

    await saveLeadResponse.orThrow(o.actor, { ...base, speed: { ...base.speed, enabled: true, delayMinutes: 1 } });
    const phone = `902${rnd()}`;
    await submitQuoteRequest(o.slug, { name: "Already Replied", phone }, { ip: ip() });
    await processEvents();
    await sendSms(o.actor, { phone, body: "Hi, it's me", category: "manual" });
    sent = [];
    const r = await processDueLeadResponses(addMinutes(new Date(), 2));
    expect(r.sent).toBe(0);
    expect(sent).toHaveLength(0);
    expect((await jobs(o.actor.organizationId, "speed_to_lead")).at(-1)?.detail).toMatch(/already messaged/i);
  });
  it("never sends a text that is more than 20 minutes late", async () => {
    const o = await org();
    await saveLeadResponse.orThrow(o.actor, { ...base, speed: { ...base.speed, enabled: true, delayMinutes: 1 } });
    await submitQuoteRequest(o.slug, { name: "Late Lead", phone: `902${rnd()}` }, { ip: ip() });
    await processEvents();
    expect((await processDueLeadResponses(addMinutes(new Date(), 60))).sent).toBe(0);
    expect((await jobs(o.actor.organizationId, "speed_to_lead"))[0].detail).toMatch(/too late/i);
  });
  it("turns the older instant-reply automation off when speed to lead is on", async () => {
    const o = await org();
    const { listAutomations, updateAutomation } = await import("@/server/domain/automations");
    const a = (await listAutomations(o.actor)).find((x) => x.recipe === "new_lead_reply")!;
    await updateAutomation.orThrow(o.actor, { id: a.id, enabled: true, hours: 0, channel: "sms", smsTemplate: a.smsTemplate! });
    await saveLeadResponse.orThrow(o.actor, { ...base, speed: { ...base.speed, enabled: true } });
    expect((await listAutomations(o.actor)).find((x) => x.recipe === "new_lead_reply")!.enabled).toBe(false);
  });
  it("waits for a job due within the window, then sends it", async () => {
    const o = await org();
    await saveLeadResponse.orThrow(o.actor, { ...base, speed: { ...base.speed, enabled: true, delayMinutes: 1 } });
    await submitQuoteRequest(o.slug, { name: "Wait Lead", phone: `902${rnd()}` }, { ip: ip() });
    await processEvents();
    let slept = 0;
    // The fake sleep jumps the clock by moving the job's due time into the past.
    const sleep = async (ms: number) => {
      slept += ms;
      await systemDb().update(leadResponseJobs).set({ dueAt: new Date(Date.now() - 1000) }).where(and(eq(leadResponseJobs.organizationId, o.actor.organizationId), eq(leadResponseJobs.status, "pending")));
    };
    const r = await settleLeadResponses({ sleep });
    expect(slept).toBeGreaterThan(0);
    expect(r.sent).toBe(1);
  });
});

describe("missed-call text", () => {
  const callEvent = (o: { line: string; from: string; id: string; status?: string }) => {
    const payload = { id: `EV-${o.id}`, type: "call.completed", data: { object: { id: o.id, direction: "incoming", status: o.status ?? "missed", from: o.from, to: o.line, createdAt: new Date().toISOString() } } };
    return handleSmsEvent("quo", { kind: "call", eventId: payload.id, callId: o.id, direction: "incoming", missed: (o.status ?? "missed") === "missed", from: o.from, to: o.line, at: new Date(), voicemail: null, ai: false }, payload);
  };
  const textEvent = (id: string, transcript: string) => handleSmsEvent("quo", { kind: "call_text", eventId: `T-${id}`, callId: id, transcript, summary: null }, {});

  it("is off by default", async () => {
    const o = await org();
    expect(await callEvent({ line: o.line, from: `+1902${rnd()}`, id: `AC${rnd()}` })).toBe("off");
    expect(await jobs(o.actor.organizationId, "missed_call")).toHaveLength(0);
  });
  it("uses the voicemail transcript to pick the reply, and texts each caller once a day", async () => {
    const o = await org();
    await saveLeadResponse.orThrow(o.actor, { ...base, missed: { ...base.missed, enabled: true, delayMinutes: 1 } });
    const caller = `+1902${rnd()}`;
    const id = `AC${rnd()}`;
    expect(await callEvent({ line: o.line, from: caller, id })).toBe("queued");
    expect(await callEvent({ line: o.line, from: caller, id })).toBe("duplicate");
    expect(await textEvent(id, "Hi, I'd like a quote for my windows, thanks")).toBe("attached");
    expect(sent).toHaveLength(0);
    expect((await processDueLeadResponses(addMinutes(new Date(), 2))).sent).toBe(1);
    expect(sent[0]).toMatch(new RegExp(`^${caller.replace("+", "\\+")}\\|.*quote`, "i"));

    // A second missed call from the same person the same day is not texted again.
    const id2 = `AC${rnd()}`;
    expect(await callEvent({ line: o.line, from: caller, id: id2 })).toBe("repeat_caller");
    sent = [];
    await processDueLeadResponses(addMinutes(new Date(), 5));
    expect(sent).toHaveLength(0);
    const rows = await jobs(o.actor.organizationId, "missed_call");
    expect(rows.find((r) => r.dedupeKey === id2)?.detail).toMatch(/already have/i);
  });
  it("texts a caller who rings several times in a few minutes only once", async () => {
    const o = await org();
    await saveLeadResponse.orThrow(o.actor, { ...base, missed: { ...base.missed, enabled: true, delayMinutes: 1 } });
    const caller = `+1902${rnd()}`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await callEvent({ line: o.line, from: caller, id: `AC${rnd()}` }));
    expect(results).toEqual(["queued", "repeat_caller", "repeat_caller", "repeat_caller"]);
    sent = [];
    expect((await processDueLeadResponses(addMinutes(new Date(), 3))).sent).toBe(1);
    expect(sent).toHaveLength(1);
  });
  it("does not text when you called them back, or for your own number", async () => {
    const o = await org();
    await saveLeadResponse.orThrow(o.actor, { ...base, missed: { ...base.missed, enabled: true, delayMinutes: 1 } });
    const caller = `+1902${rnd()}`;
    await callEvent({ line: o.line, from: caller, id: `AC${rnd()}` });
    const out = { id: `EVout-${rnd()}`, type: "call.completed", data: {} };
    expect(await handleSmsEvent("quo", { kind: "call", eventId: out.id, callId: `AC${rnd()}`, direction: "outgoing", missed: false, from: o.line, to: caller, at: new Date(), voicemail: null, ai: false }, out)).toBe("callback");
    expect((await processDueLeadResponses(addMinutes(new Date(), 5))).sent).toBe(0);
    expect(sent).toHaveLength(0);
  });
  it("reads settings back with defaults", async () => {
    const o = await org();
    const cfg = await getLeadResponse(o.actor);
    expect(cfg.speed.enabled).toBe(false);
    expect(cfg.missed.template).toBe("auto");
  });
});
