import { afterEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, leadSources, leads, organizations } from "@/server/db/schema";
import { createCustomer, mergeCustomers } from "@/server/domain/customers";
import { convertLead } from "@/server/domain/leads";
import { customerHubLink, getCustomerHub } from "@/server/domain/customers/hub";
import { submitQuoteRequest } from "@/server/domain/quote-form";
import { ensureReferralCode, markReferralRewarded, referralLanding, referralReport, setReferralSettings } from "@/server/domain/referrals";
import { processEvents } from "@/server/events/processor";
import { runDueAutomations } from "@/server/automations/engine";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { addMember, createOrgWithOwner } from "../support/factories";

const sent: string[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push(`${i.to}|${i.body}`), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
afterEach(() => setSmsProviderForTests(null));
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
// Never the same one twice: a neighbour with the referrer's own phone rightly gets no credit.
let nextPhone = Math.floor(1000 + Math.random() * 4000);
const phone = () => `902555${nextPhone++}`;

async function org(name: string) {
  const o = await createOrgWithOwner(name);
  const [row] = await systemDb().select().from(organizations).where(eq(organizations.id, o.actor.organizationId));
  return { ...o, slug: row.slug };
}
async function customer(o: Awaited<ReturnType<typeof org>>, first: string, p = phone(), email = `${first.toLowerCase()}${Math.floor(Math.random() * 1e6)}@example.com`) {
  const c = await createCustomer(o.actor, { firstName: first, lastName: "Ref", phone: p, email });
  if (!c.ok) throw new Error(c.error.message);
  return { id: c.data.id, phone: p, email };
}
const leadFor = async (orgId: string, name: string) => (await systemDb().select({ l: leads, source: leadSources.key }).from(leads).leftJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(and(eq(leads.organizationId, orgId), eq(leads.firstName, name))))[0];

describe("refer a neighbour", () => {
  it("shows nothing until the owner turns it on, then gives a stable private link", async () => {
    const o = await org("Refer Washes One");
    const tara = await addMember(o.actor, "technician", "Tara Ref");
    const c = await customer(o, "Rita");
    const link = await customerHubLink.orThrow(o.actor, { customerId: c.id });
    const token = link.url.split("/p/hub/")[1];
    expect((await getCustomerHub(token))!.referral).toBeNull();
    expect((await setReferralSettings(tara.actor, { enabled: true, reward: "x" })).ok).toBe(false);
    await setReferralSettings.orThrow(o.actor, { enabled: true, reward: "$25 off your next visit" });
    const a = (await getCustomerHub(token))!.referral!;
    const b = (await getCustomerHub(token))!.referral!;
    expect(a.url).toBe(b.url);
    // Opening the page again doesn't touch the customer's record.
    const stamp = async () => (await systemDb().execute<{ u: string; n: number }>(sql`select updated_at::text as u, (select count(*)::int from audit_logs where entity_id = ${c.id}) as n from customers where id = ${c.id}`))[0];
    const before = await stamp();
    await getCustomerHub(token);
    expect(await stamp()).toEqual(before);
    expect(a.url).toMatch(/\/refer\/[A-HJKMNP-Z2-9]{10}$/);
    expect(a.reward).toBe("$25 off your next visit");
    // Two page loads at once end up with the same code.
    const d = await customer(o, "Dana");
    const [x, y] = await Promise.all([ensureReferralCode(d.id), ensureReferralCode(d.id)]);
    expect(x).toBe(y);
    expect(await referralLanding(a.url.split("/refer/")[1])).toBe(`/q/${o.slug}?ref=${a.url.split("/refer/")[1]}`);
    expect(await referralLanding("not-a-code")).toBeNull();
  });

  it("credits the lead to the referrer, carries it to the customer, and counts it in the report", async () => {
    setSmsProviderForTests(fake);
    sent.length = 0;
    const o = await org("Refer Washes Two");
    await setReferralSettings.orThrow(o.actor, { enabled: true, reward: "$25 off" });
    const rita = await customer(o, "Rita");
    const code = (await ensureReferralCode(rita.id))!;
    const r = await submitQuoteRequest(o.slug, { name: "Nell Neighbour", phone: phone(), email: "nell@example.com", ref: code }, { ip: ip() });
    expect(r.ok).toBe(true);
    const nell = await leadFor(o.actor.organizationId, "Nell");
    expect(nell.l.referredByCustomerId).toBe(rita.id);
    expect(nell.source).toBe("referral");
    expect(nell.l.message).toContain("Referred by Rita Ref");

    // A shared phone is the referrer themselves: the lead is kept, with no credit.
    await submitQuoteRequest(o.slug, { name: "Rita Again", phone: rita.phone, ref: code }, { ip: ip() });
    const again = await leadFor(o.actor.organizationId, "Rita");
    expect(again.l.referredByCustomerId).toBeNull();
    expect(again.source).not.toBe("referral");
    // So is a shared email.
    await submitQuoteRequest(o.slug, { name: "Rita Mail", email: rita.email.toUpperCase(), ref: code }, { ip: ip() });
    expect((await leadFor(o.actor.organizationId, "Rita"))).toBeTruthy();
    const mail = await leadFor(o.actor.organizationId, "Rita");
    expect(mail.l.referredByCustomerId).toBeNull();

    // Badly formed codes are ignored without an error.
    const junk = await submitQuoteRequest(o.slug, { name: "Jun Junk", phone: phone(), ref: "' or 1=1 --" }, { ip: ip() });
    expect(junk.ok).toBe(true);
    expect((await leadFor(o.actor.organizationId, "Jun")).l.referredByCustomerId).toBeNull();

    const conv = await convertLead.orThrow(o.actor, { id: nell.l.id });
    const [nellCustomer] = await systemDb().select().from(customers).where(eq(customers.id, conv.customerId));
    expect(nellCustomer.referredByCustomerId).toBe(rita.id);

    const report = await referralReport(o.actor);
    expect(report.totals).toMatchObject({ referrers: 1, customers: 1, won: 0, owed: 0 });
    expect(report.referrers[0].name).toBe("Rita Ref");

    // Squall tells nobody: the referrer gets no email or text.
    await processEvents();
    await runDueAutomations();
    const [{ n }] = await systemDb().execute<{ n: number }>(sql`select count(*)::int as n from outbound_emails where organization_id = ${o.actor.organizationId} and lower(to_address) = lower(${rita.email})`);
    expect(n).toBe(0);
    expect(sent.filter((s) => s.includes(rita.phone.slice(-7)))).toEqual([]);

    // Thank-you: only for a referred customer, and only the owner side marks it.
    expect((await markReferralRewarded(o.actor, { customerId: rita.id, rewarded: true })).ok).toBe(false);
    expect((await markReferralRewarded(o.actor, { customerId: conv.customerId, rewarded: true })).ok).toBe(true);
    const [after] = await systemDb().select({ at: customers.referralRewardedAt }).from(customers).where(eq(customers.id, conv.customerId));
    expect(after.at).not.toBeNull();
  });

  it("a code from another business, or while referrals are off, gives no credit", async () => {
    const a = await org("Refer Washes Three");
    const b = await org("Refer Washes Four");
    await setReferralSettings.orThrow(a.actor, { enabled: true });
    await setReferralSettings.orThrow(b.actor, { enabled: true });
    const rita = await customer(a, "Rita");
    const code = (await ensureReferralCode(rita.id))!;
    await submitQuoteRequest(b.slug, { name: "Cross Over", phone: phone(), ref: code }, { ip: ip() });
    expect((await leadFor(b.actor.organizationId, "Cross")).l.referredByCustomerId).toBeNull();
    await setReferralSettings.orThrow(a.actor, { enabled: false });
    await submitQuoteRequest(a.slug, { name: "Late Comer", phone: phone(), ref: code }, { ip: ip() });
    expect((await leadFor(a.actor.organizationId, "Late")).l.referredByCustomerId).toBeNull();
  });

  it("merging customers keeps referrals: referred people follow, the old link still works", async () => {
    const o = await org("Refer Washes Five");
    await setReferralSettings.orThrow(o.actor, { enabled: true });
    const keep = await customer(o, "Keep");
    const dupe = await customer(o, "Dupe");
    const code = (await ensureReferralCode(dupe.id))!;
    const friend = await customer(o, "Friend");
    await systemDb().update(customers).set({ referredByCustomerId: dupe.id }).where(eq(customers.id, friend.id));
    await mergeCustomers.orThrow(o.actor, { sourceId: dupe.id, targetId: keep.id });
    const [f] = await systemDb().select({ by: customers.referredByCustomerId }).from(customers).where(eq(customers.id, friend.id));
    expect(f.by).toBe(keep.id);
    await submitQuoteRequest(o.slug, { name: "Old Link", phone: phone(), ref: code }, { ip: ip() });
    expect((await leadFor(o.actor.organizationId, "Old")).l.referredByCustomerId).toBe(keep.id);
  });
});
