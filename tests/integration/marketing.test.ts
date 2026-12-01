import { afterEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { campaignRecipients, campaigns, customers, jobs, outboundEmails } from "@/server/db/schema";
import { createCustomer, mergeCustomers } from "@/server/domain/customers";
import { createJob, transitionJobStatus } from "@/server/domain/jobs";
import { saveNumber } from "@/server/domain/inbox";
import { cancelCampaign, computeAudience, listCampaigns, launchCampaign, processCampaigns, saveCampaign, unsubscribe, unsubscribeInfo, unsubscribeToken } from "@/server/domain/marketing";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { businessSlot, createOrgWithOwner } from "../support/factories";

const sent: { to: string; body: string }[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push({ to: i.to, body: i.body }), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
afterEach(() => setSmsProviderForTests(null));
const rnd = () => `902${Math.floor(1000000 + Math.random() * 8999999)}`;

async function setup() {
  const o = await createOrgWithOwner();
  await saveNumber.orThrow(o.actor, { phone: rnd() });
  const mk = async (first: string, extra: Record<string, unknown> = {}) => createCustomer.orThrow(o.actor, { firstName: first, lastName: "Test", phone: rnd(), email: `${first.toLowerCase()}.${Math.random().toString(36).slice(2, 6)}@example.com`, ...extra } as never);
  const serviced = async (customerId: string, daysAgo: number) => {
    const j = await createJob.orThrow(o.actor, { customerId, items: [{ name: "Windows", quantity: 1, unitPriceCents: 20000 }], startsAt: businessSlot(3).toISOString() } as never);
    await transitionJobStatus.orThrow(o.actor, { id: j.id, to: "started" });
    await transitionJobStatus.orThrow(o.actor, { id: j.id, to: "completed" });
    await systemDb().update(jobs).set({ completedAt: sql`now() - make_interval(days => ${daysAgo})` }).where(eq(jobs.id, j.id));
  };
  // recent customer (implied consent), opted-in prospect (express), old customer (no consent), opted out, no phone
  const recent = await mk("Recent", { tags: ["vip"] });
  await serviced(recent.id, 100);
  const optedIn = await mk("Optin");
  await systemDb().update(customers).set({ marketingConsentAt: new Date(), marketingConsentSource: "test" }).where(eq(customers.id, optedIn.id));
  const old = await mk("Old");
  await serviced(old.id, 800);
  const stopped = await mk("Stopped");
  await serviced(stopped.id, 30);
  await systemDb().update(customers).set({ smsOptIn: false }).where(eq(customers.id, stopped.id));
  const nophone = await mk("Nophone", { phone: null });
  await serviced(nophone.id, 30);
  return { ...o, recent, optedIn, old, stopped, nophone };
}

describe("marketing audience (CASL)", () => {
  it("includes only express or implied (purchase within 2 years) consent and reports why others are left out", async () => {
    const o = await setup();
    const a = await computeAudience(o.actor.organizationId, "sms", {});
    expect(a.eligible.map((e) => [e.name, e.basis]).sort()).toEqual([["Optin Test", "express"], ["Recent Test", "implied"]]);
    expect(a.excluded).toEqual({ noAddress: 1, optedOut: 1, noConsent: 1 });
    expect((await computeAudience(o.actor.organizationId, "sms", { tags: ["vip"] })).eligible.map((e) => e.name)).toEqual(["Recent Test"]);
    expect((await computeAudience(o.actor.organizationId, "sms", { lastServiceWithinDays: 60 })).eligible).toHaveLength(0);
    // email: the no-phone customer is reachable, and texting STOP doesn't unsubscribe from email
    expect((await computeAudience(o.actor.organizationId, "email", {})).eligible.map((e) => e.name).sort()).toEqual(["Nophone Test", "Optin Test", "Recent Test", "Stopped Test"]);
  });
});

describe("campaigns", () => {
  it("text campaign: audience frozen at launch, STOP line added, people who opt out meanwhile are skipped", async () => {
    setSmsProviderForTests(fake);
    const o = await setup();
    const c = await saveCampaign.orThrow(o.actor, { name: "Spring", channel: "sms", segment: {}, smsBody: "Hi {first_name}, {company} is booking spring cleans!" } as never);
    await launchCampaign.orThrow(o.actor, { id: c.id, confirm: true });
    expect((await saveCampaign(o.actor, { id: c.id, name: "x", channel: "sms", smsBody: "x" } as never)).ok).toBe(false); // no edits after launch
    await systemDb().update(customers).set({ smsOptIn: false }).where(eq(customers.id, o.optedIn.id));
    const r = await processCampaigns();
    expect(r.sent).toBeGreaterThanOrEqual(1);
    const recips = await systemDb().select().from(campaignRecipients).where(eq(campaignRecipients.campaignId, c.id));
    expect(recips.map((x) => x.status).sort()).toEqual(["sent", "skipped"]);
    expect(sent.some((s) => s.body === "Hi Recent, Test Washes is booking spring cleans! Reply STOP to opt out.")).toBe(true);
    const [after] = await systemDb().select().from(campaigns).where(eq(campaigns.id, c.id));
    expect(after.status).toBe("sent");
    // regression: list counts come from correlated subqueries
    const listed = (await listCampaigns(o.actor)).find((x) => x.c.id === c.id)!;
    expect(listed.sent).toBe(1);
  });

  it("email campaign is recorded as not sent while email is disconnected, with sender details and an unsubscribe link", async () => {
    const o = await setup();
    const c = await saveCampaign.orThrow(o.actor, { name: "Fall", channel: "email", segment: {}, emailSubject: "Fall gutters, {first_name}", emailBody: "Book your fall gutter clean." } as never);
    await launchCampaign.orThrow(o.actor, { id: c.id, confirm: true });
    await processCampaigns();
    const recips = await systemDb().select().from(campaignRecipients).where(eq(campaignRecipients.campaignId, c.id));
    expect(recips.every((x) => x.status === "not_sent")).toBe(true);
    const mails = await systemDb().select().from(outboundEmails).where(and(eq(outboundEmails.organizationId, o.actor.organizationId), eq(outboundEmails.category, "campaign")));
    expect(mails).toHaveLength(4);
    expect(mails[0].html).toMatch(/\/u\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    expect(mails[0].html).toMatch(/Unsubscribe/);
  });

  it("scheduled campaigns can be stopped; an empty audience can't be launched", async () => {
    const o = await createOrgWithOwner();
    const c = await saveCampaign.orThrow(o.actor, { name: "Nobody", channel: "sms", segment: {}, smsBody: "Hi" } as never);
    expect((await launchCampaign(o.actor, { id: c.id, confirm: true })).ok).toBe(false);
    await launchCampaign.orThrow(o.actor, { id: c.id, confirm: true, scheduledAt: new Date(Date.now() + 3600_000).toISOString() });
    await cancelCampaign.orThrow(o.actor, { id: c.id });
    const [after] = await systemDb().select().from(campaigns).where(eq(campaigns.id, c.id));
    expect(after.status).toBe("cancelled");
  });
});

describe("unsubscribe links", () => {
  it("signed per customer and channel; tampering is rejected; unsubscribing removes consent", async () => {
    const o = await setup();
    const t = unsubscribeToken(o.optedIn.id, "email");
    expect((await unsubscribeInfo(t))?.subscribed).toBe(true);
    expect(await unsubscribeInfo(t.slice(0, -2) + "xx")).toBeNull();
    expect(await unsubscribeInfo(unsubscribeToken(o.optedIn.id, "sms").split(".")[0] + "." + t.split(".")[1])).toBeNull();
    expect(await unsubscribe(t)).toBe(true);
    const [c] = await systemDb().select().from(customers).where(eq(customers.id, o.optedIn.id));
    expect(c.emailOptIn).toBe(false);
    expect(c.marketingConsentAt).toBeNull();
    expect((await unsubscribeInfo(t))?.subscribed).toBe(false);
  });

  it("merging customers who both got the same campaign keeps one recipient row", async () => {
    setSmsProviderForTests(fake);
    const o = await setup();
    const c = await saveCampaign.orThrow(o.actor, { name: "Dup", channel: "email", segment: {}, emailSubject: "Hi", emailBody: "Hi" } as never);
    await launchCampaign.orThrow(o.actor, { id: c.id, confirm: true });
    await mergeCustomers.orThrow(o.actor, { sourceId: o.optedIn.id, targetId: o.recent.id });
    const rows = await systemDb().select().from(campaignRecipients).where(eq(campaignRecipients.campaignId, c.id));
    expect(rows.filter((r) => r.customerId === o.recent.id)).toHaveLength(1);
  });
});
