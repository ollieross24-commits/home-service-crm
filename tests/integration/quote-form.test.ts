import { afterEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { automationRuns, customers, leadSources, leads, notifications, organizations } from "@/server/db/schema";
import { submitQuoteRequest } from "@/server/domain/quote-form";
import { convertLead } from "@/server/domain/leads";
import { saveNumber } from "@/server/domain/inbox";
import { listAutomations, updateAutomation } from "@/server/domain/automations";
import { runDueAutomations } from "@/server/automations/engine";
import { processEvents } from "@/server/events/processor";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { createOrgWithOwner } from "../support/factories";

const sent: string[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push(`${i.to}|${i.body}`), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
afterEach(() => setSmsProviderForTests(null));
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

async function org() {
  const o = await createOrgWithOwner();
  const [row] = await systemDb().select().from(organizations).where(eq(organizations.id, o.actor.organizationId));
  return { ...o, slug: row.slug };
}

describe("public quote form", () => {
  it("creates a lead with the QR source and consent, alerts the team, and consent carries over to the customer", async () => {
    const o = await org();
    const r = await submitQuoteRequest(o.slug, { name: "Mary Ann Jones", phone: "(902) 555-0161", email: "mary@example.com", address: "4 Pine Rd", city: "Stratford", services: ["Window Cleaning"], message: "Two storey", marketingConsent: "on", src: "qr" }, { ip: ip() });
    expect(r.ok).toBe(true);
    const [lead] = await systemDb().select({ l: leads, source: leadSources.key }).from(leads).leftJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(eq(leads.organizationId, o.actor.organizationId));
    expect(lead.l).toMatchObject({ firstName: "Mary", lastName: "Ann Jones", city: "Stratford", servicesInterested: ["Window Cleaning"], createdBy: null });
    expect(lead.source).toBe("qr");
    expect(lead.l.marketingConsentAt).not.toBeNull();
    await processEvents();
    const n = await systemDb().select().from(notifications).where(and(eq(notifications.userId, o.actor.userId!), eq(notifications.type, "lead.created")));
    expect(n).toHaveLength(1);
    const conv = await convertLead.orThrow(o.actor, { id: lead.l.id });
    const [c] = await systemDb().select().from(customers).where(eq(customers.id, conv.customerId));
    expect(c.marketingConsentSource).toBe("Quote form (qr)");
  });

  it("requires a way to reach the person; bots filling the hidden field are silently dropped", async () => {
    const o = await org();
    const bad = await submitQuoteRequest(o.slug, { name: "No Contact" }, { ip: ip() });
    expect(!bad.ok && bad.error.fieldErrors?.phone).toBeTruthy();
    const bot = await submitQuoteRequest(o.slug, { name: "Spam Bot", email: "x@example.com", website: "http://spam" }, { ip: ip() });
    expect(bot.ok).toBe(true);
    expect(await systemDb().select().from(leads).where(eq(leads.organizationId, o.actor.organizationId))).toHaveLength(0);
    expect((await submitQuoteRequest("no-such-business", { name: "A B", email: "a@example.com" }, { ip: ip() })).ok).toBe(false);
  });

  it("limits repeated submissions from one address", async () => {
    const o = await org();
    const addr = ip();
    const results = [];
    for (let i = 0; i < 6; i++) results.push((await submitQuoteRequest(o.slug, { name: `P ${i}`, email: `p${i}@example.com` }, { ip: addr })).ok);
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(results[5]).toBe(false);
  });

  it("the instant-reply automation texts website leads right away", async () => {
    setSmsProviderForTests(fake);
    const o = await org();
    await saveNumber.orThrow(o.actor, { phone: "902 555 0999" });
    const a = (await listAutomations(o.actor)).find((x) => x.recipe === "new_lead_reply")!;
    await updateAutomation.orThrow(o.actor, { id: a.id, enabled: true, hours: 0, channel: "sms", smsTemplate: a.smsTemplate! });
    await submitQuoteRequest(o.slug, { name: "Quick Reply", phone: "902 555 0177" }, { ip: ip() });
    await processEvents();
    expect(await systemDb().select().from(automationRuns).where(eq(automationRuns.automationId, a.id))).toHaveLength(1);
    expect((await runDueAutomations()).sent).toBe(1);
    expect(sent.at(-1)).toMatch(/^\+19025550177\|Hi Quick, thanks for reaching out to Test Washes/);
  });
});
