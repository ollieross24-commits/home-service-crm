import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { affiliateCommissions, affiliateReferrals, affiliates, clientAccounts, organizations, outboundPages, outboundProspects } from "@/server/db/schema";
import { addAmount, affiliateDetail, affiliatePortal, affiliatesOverview, askToJoin, exportPayouts, followAffiliate, newPortalLink, publicProgram, recordPayout, removeAffiliate, saveAffiliate, savePayTo, saveProgram, setAffiliateStatus, setReferrer, undoPayout, voidCommission } from "@/server/domain/affiliates";
import { syncCommissions } from "@/server/domain/affiliates/sync";
import { createClient, joinPlan, savePlan } from "@/server/domain/clients";
import { addProspect, mergeProspects } from "@/server/domain/outbound";
import { submitPage } from "@/server/domain/outbound/pages";
import { setBillingProviderForTests, type BillingProvider, type MoneyBack, type PaidInvoice } from "@/server/integrations/billing";
import { actorFor, createOrgWithOwner, createUser } from "../support/factories";
import { createAgency } from "../support/agency";

const DAY = 86400_000;
let bills: PaidInvoice[] = [];
let back: MoneyBack[] = [];
beforeEach(() => {
  bills = [];
  back = [];
  setBillingProviderForTests({
    isConfigured: () => true,
    ensureCustomer: async (o) => o.customerId ?? `cus_${o.id}`,
    createCheckout: async () => "https://stripe.test/c",
    createPortal: async () => "https://stripe.test/p",
    parseWebhook: () => null,
    listPaidInvoices: async (since) => bills.filter((b) => b.paidAt >= since),
    listMoneyBack: async () => back,
  } satisfies BillingProvider);
});
afterEach(() => setBillingProviderForTests(null));

const rnd = () => crypto.randomUUID().slice(0, 8);
const TERMS = { kind: "percent" as const, percent: "20", payments: "2" };

async function setUp(terms: Partial<{ kind: "percent" | "fixed"; percent: string; amount: string; payments: string }> = {}, holdDays = 30) {
  const a = await createAgency(`Agency ${rnd()}`);
  const plan = await savePlan(a.actor, { name: "Growth", price: "200", setup: "", trialDays: "14", maxPeople: "", selfServe: true });
  const [{ slug }] = await systemDb().query.clientPlans.findMany({ where: (t, { eq }) => eq(t.id, plan.id), columns: { slug: true } });
  await saveProgram(a.actor, { terms: { ...TERMS, ...terms }, holdDays, cookieDays: 60, targets: [{ kind: "plan", id: plan.id }], open: true });
  const code = `sam-${rnd()}`;
  const sam = await saveAffiliate(a.actor, { name: "Sam Sender", email: `sam-${rnd()}@x.test`, code, terms: null, payTo: "Interac to sam@x.test" });
  return { ...a, planId: plan.id, planSlug: slug, samId: sam.id, code };
}

/** A business signs up from the plan page after using an affiliate's link, and starts paying. */
async function signUp(s: { planSlug: string }, code: string | null) {
  const b = await createOrgWithOwner(`Client ${rnd()}`);
  const customerId = `cus_${rnd()}`;
  await systemDb().update(organizations).set({ billingStatus: "trialing", billingCustomerId: customerId }).where(eq(organizations.id, b.organizationId));
  expect(await joinPlan(b.organizationId, b.owner.id, s.planSlug, code)).toBe(true);
  const [acct] = await systemDb().select().from(clientAccounts).where(eq(clientAccounts.clientOrgId, b.organizationId));
  return { ...b, customerId, accountId: acct.id };
}
const bill = (customerId: string, daysFromNow: number, over: Partial<PaidInvoice> = {}): PaidInvoice => {
  const id = `in_${rnd()}`;
  return { id, customerId, amountCents: 23000, beforeTaxCents: 20000, currency: "cad", paidAt: new Date(Date.now() + daysFromNow * DAY + 60_000), paymentRefs: [`pi_${id}`], ...over };
};
const later = (days: number) => new Date(Date.now() + days * DAY);

describe("affiliates", () => {
  it("credits a sign-up, pays on the first payments before tax, waits out the hold and records the payout once", async () => {
    const s = await setUp();
    const c = await signUp(s, s.code);
    bills = [bill(c.customerId, 0), bill(c.customerId, 30), bill(c.customerId, 60), bill("cus_stranger", 0), bill(c.customerId, 1, { currency: "usd" })];
    expect(await syncCommissions(later(61))).toMatchObject({ added: 2 });
    expect(await syncCommissions(later(61))).toMatchObject({ added: 0 });

    let d = await affiliateDetail(s.actor, s.samId, later(31));
    expect(d.totals).toEqual({ earned: 8000, due: 4000, held: 4000, paid: 0 });
    expect(d.people).toHaveLength(1);

    const pay = { affiliateId: s.samId, paidOn: "2026-12-24", method: "Interac", reference: "" };
    await expect(recordPayout(s.actor, { ...pay, cents: 8000 }, later(31))).rejects.toThrow(/amount changed/);
    // Pressed twice: only one goes through.
    const twice = await Promise.allSettled([recordPayout(s.actor, { ...pay, cents: 4000 }, later(31)), recordPayout(s.actor, { ...pay, cents: 4000 }, later(31))]);
    expect(twice.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    d = await affiliateDetail(s.actor, s.samId, later(31));
    expect(d.totals).toEqual({ earned: 8000, due: 0, held: 4000, paid: 4000 });
    expect(await exportPayouts(s.actor)).toContain("Sam Sender");
    await expect(voidCommission(s.actor, d.commissions.find((x) => x.paidOut)!.id, "x")).rejects.toThrow(/already paid out/);

    await undoPayout(s.actor, d.payouts[0].id);
    expect((await affiliateDetail(s.actor, s.samId, later(31))).totals).toMatchObject({ due: 4000, paid: 0 });
  });

  it("shrinks a commission when the client is refunded, and takes it off the next payout when it was paid already", async () => {
    const s = await setUp({}, 0);
    const c = await signUp(s, s.code);
    const [one, two] = [bill(c.customerId, 0), bill(c.customerId, 1)];
    bills = [one, two];
    await syncCommissions(later(2));
    back = [{ paymentRef: one.paymentRefs![0], cents: 11500 }];
    expect(await syncCommissions(later(2))).toMatchObject({ reduced: 1 });
    expect(await syncCommissions(later(2))).toMatchObject({ reduced: 0 });
    expect((await affiliateDetail(s.actor, s.samId, later(2))).totals).toMatchObject({ due: 6000 });
    const paid = await recordPayout(s.actor, { affiliateId: s.samId, paidOn: "2026-12-24", cents: 6000 }, later(2));

    // The rest of the first bill goes back after the payout.
    back.push({ paymentRef: one.paymentRefs![0], cents: 11500 });
    await syncCommissions(later(3));
    await syncCommissions(later(3));
    expect((await affiliateDetail(s.actor, s.samId, later(3))).totals).toEqual({ earned: 4000, due: -2000, held: 0, paid: 6000 });
    expect((await affiliatesOverview(s.actor, later(3))).dueCents).toBe(0);
    // Undone: what's owed is the same total, not less.
    await undoPayout(s.actor, paid.id);
    back.push({ paymentRef: two.paymentRefs![0], cents: 23000 });
    await syncCommissions(later(3));
    expect((await affiliateDetail(s.actor, s.samId, later(3))).totals).toEqual({ earned: 0, due: 0, held: 0, paid: 0 });
  });

  it("pays a fixed amount once, never more than the client paid", async () => {
    const s = await setUp({ kind: "fixed", amount: "150", payments: "1" }, 0);
    const [c, d] = [await signUp(s, s.code), await signUp(s, s.code)];
    bills = [bill(c.customerId, 0), bill(c.customerId, 30), bill(d.customerId, 0, { amountCents: 5000, beforeTaxCents: 5000 })];
    await syncCommissions(later(31));
    const rows = (await affiliateDetail(s.actor, s.samId)).commissions.map((x) => x.cents).sort((a, b) => a - b);
    expect(rows).toEqual([5000, 15000]);
  });

  it("keeps the deal each client came with, and moves only later payments when the credit moves", async () => {
    const s = await setUp({ payments: "" }, 0);
    const c = await signUp(s, s.code);
    const amy = await saveAffiliate(s.actor, { name: "Amy", email: `amy-${rnd()}@x.test`, terms: { kind: "percent", percent: "50" } });
    await saveProgram(s.actor, { terms: { kind: "percent", percent: "1", payments: "1" }, holdDays: 0, cookieDays: 5, targets: [{ kind: "plan", id: s.planId }], open: true });
    bills = [bill(c.customerId, 0, { paidAt: new Date() })];
    await new Promise((r) => setTimeout(r, 5));
    await setReferrer(s.actor, c.accountId, amy.id);
    bills.push(bill(c.customerId, 30));
    // Stripe is only asked afterwards, and each bill still finds the right person.
    await syncCommissions(later(31));
    expect((await affiliateDetail(s.actor, s.samId, later(31))).totals.earned).toBe(4000);
    expect((await affiliateDetail(s.actor, amy.id, later(31))).totals.earned).toBe(10000);
    await setReferrer(s.actor, c.accountId, null);
    expect(await systemDb().select().from(affiliateReferrals).where(eq(affiliateReferrals.clientAccountId, c.accountId)).then((r) => r.every((x) => x.endedAt))).toBe(true);
  });

  it("credits a new prospect from a form, follows them to their account, and skips people already on file", async () => {
    const s = await setUp();
    const slug = `p-${rnd()}`;
    await systemDb().insert(outboundPages).values({ organizationId: s.organizationId, kind: "form", name: "Ask", slug, live: true, blocks: [], form: { fields: [{ id: "name1", kind: "name", label: "Name", required: true, options: [] }, { id: "mail1", kind: "email", label: "Email", required: true, options: [] }], button: "Send", after: "thanks", thanksTitle: "Thanks", thanksBody: "" } as never, style: {} as never });
    const mail = `lee-${rnd()}@x.test`;
    await submitPage(slug, { answers: { name1: "Lee", mail1: mail } }, s.code);
    await submitPage(slug, { answers: { name1: "Lee", mail1: mail } }, s.code);
    const [lee] = await systemDb().select().from(outboundProspects).where(and(eq(outboundProspects.organizationId, s.organizationId), eq(outboundProspects.email, mail)));
    // Known already, their own email, a made-up code: nobody earns.
    await addProspect.orThrow(s.actor, { company: "Old Friend", email: "old@x.test" } as never);
    await submitPage(slug, { answers: { name1: "Old", mail1: "old@x.test" } }, s.code);
    const [sam] = await systemDb().select().from(affiliates).where(eq(affiliates.id, s.samId));
    await submitPage(slug, { answers: { name1: "Me", mail1: sam.email } }, s.code);
    await submitPage(slug, { answers: { name1: "Zed", mail1: `z-${rnd()}@x.test` } }, "nobody-here");
    expect((await affiliateDetail(s.actor, s.samId)).people).toHaveLength(1);

    // Merged into another record, then opened as a client: still Sam's.
    const other = await addProspect.orThrow(s.actor, { company: "Lee Lawns" } as never);
    await mergeProspects.orThrow(s.actor, { keepId: (other as { id: string }).id, dropId: lee.id });
    await createClient(s.actor, { name: "Lee Lawns", ownerName: "Lee", ownerEmail: mail, province: "PE", industries: ["exterior_cleaning"], planId: s.planId, prospectId: (other as { id: string }).id });
    const { people } = await affiliateDetail(s.actor, s.samId);
    expect(people).toHaveLength(1);
    expect(people[0].client).toMatchObject({ name: "Lee Lawns", state: "setup" });
  });

  it("sends links only to the program's own live pages, and paused people's links stop counting", async () => {
    const s = await setUp();
    expect(await followAffiliate(s.code, [], true)).toEqual({ to: `/join/${s.planSlug}`, remember: { code: s.code, days: 60 } });
    expect(await followAffiliate(s.code, ["join", s.planSlug], true)).toMatchObject({ to: `/join/${s.planSlug}` });
    for (const path of [["join", "something-else"], ["l", s.planSlug], ["join"], ["//evil.test"]]) expect(await followAffiliate(s.code, path, true)).toBeNull();
    expect((await affiliateDetail(s.actor, s.samId)).visits).toBe(2);
    await setAffiliateStatus(s.actor, s.samId, "paused");
    expect(await followAffiliate(s.code, [], true)).toMatchObject({ remember: null });
    await signUp(s, s.code);
    expect((await affiliateDetail(s.actor, s.samId)).people).toHaveLength(0);
  });

  it("takes requests to join, says the same to everybody, and counts nothing until they're let in", async () => {
    const s = await setUp();
    const [{ slug }] = await systemDb().query.affiliatePrograms.findMany({ where: (t, { eq }) => eq(t.organizationId, s.organizationId) });
    expect(await publicProgram(slug)).toMatchObject({ deal: "20% of their first 2 payments" });
    const ask = { name: "Pat <b>Partner</b>", email: `Pat-${rnd()}@x.test`, agreed: true as const };
    await askToJoin(slug, ask);
    await askToJoin(slug, ask);
    await expect(askToJoin(slug, { ...ask, agreed: false as never })).rejects.toThrow(/Tick the box/);
    const pat = (await affiliatesOverview(s.actor)).people.filter((p) => p.status === "pending");
    expect(pat).toHaveLength(1);
    expect(pat[0].name).not.toContain("<");
    const [row] = await systemDb().select().from(affiliates).where(eq(affiliates.id, pat[0].id));
    expect(await followAffiliate(row.code, [], true)).toBeNull();
    await setAffiliateStatus(s.actor, row.id, "active");
    expect(await followAffiliate(row.code, [], true)).not.toBeNull();
    await removeAffiliate(s.actor, row.id);
    await addAmount(s.actor, { affiliateId: s.samId, amount: "-12.50", note: "Took back a bonus" });
    expect((await affiliateDetail(s.actor, s.samId)).totals.due).toBe(-1250);
    await expect(removeAffiliate(s.actor, s.samId)).rejects.toThrow(/record stays/);
  });

  it("shows an affiliate their numbers without naming anyone, and a new link ends the old one", async () => {
    const s = await setUp();
    await signUp(s, s.code);
    const d = await affiliateDetail(s.actor, s.samId);
    const token = d.portalUrl.split("/").pop()!;
    const p = (await affiliatePortal(token))!;
    expect(p.people).toHaveLength(1);
    expect(JSON.stringify(p)).not.toMatch(/Client [0-9a-f]{8}/);
    await savePayTo(token, "Interac to new@x.test");
    expect((await affiliateDetail(s.actor, s.samId)).affiliate).toMatchObject({ payTo: "Interac to new@x.test", payToChangedAt: expect.any(Date) });
    const { url } = await newPortalLink(s.actor, s.samId);
    expect(await affiliatePortal(token)).toBeNull();
    await expect(savePayTo(token, "Interac to thief@x.test")).rejects.toThrow();
    expect(await affiliatePortal(url.split("/").pop()!)).not.toBeNull();
    expect(await affiliatePortal(`${token.split(".")[0]}.AAAA`)).toBeNull();
  });

  it("is closed to other businesses and to people at the agency who don't own Squall", async () => {
    const [s, t] = [await setUp(), await setUp()];
    await expect(affiliateDetail(t.actor, s.samId)).rejects.toThrow();
    await expect(saveAffiliate(t.actor, { id: s.samId, name: "Taken", email: "t@x.test", terms: null })).rejects.toThrow();
    await expect(addAmount(t.actor, { affiliateId: s.samId, amount: "5", note: "hey" })).rejects.toThrow();
    const [c] = await systemDb().insert(affiliateCommissions).values({ organizationId: s.organizationId, affiliateId: s.samId, kind: "manual", fullCents: 100, cents: 100, earnedAt: new Date(), availableAt: new Date() }).returning();
    await expect(voidCommission(t.actor, c.id, "x")).rejects.toThrow();
    await expect(recordPayout(t.actor, { affiliateId: s.samId, cents: 100, paidOn: "2026-12-24" })).rejects.toThrow();
    // Another agency's link never earns here.
    await signUp(s, t.code);
    expect((await affiliateDetail(t.actor, t.samId)).people).toHaveLength(0);
    const plain = await createOrgWithOwner();
    await expect(affiliatesOverview(await actorFor(plain.owner.id, plain.organizationId))).rejects.toThrow();
    void createUser;
  });
});
