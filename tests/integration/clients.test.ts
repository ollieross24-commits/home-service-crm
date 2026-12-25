import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb, withTenant } from "@/server/db/client";
import { automations, clientAccounts, clientPlans, clientTemplates, customers, memberships, organizations, outboundProspects, services, webForms, automationVersions } from "@/server/db/schema";
import { applyBillingUpdate, billingStateOf, choosePlan, planOverview, startSubscription, syncPlan } from "@/server/domain/billing";
import { resetPlanGateForTests } from "@/server/domain/billing/gate";
import { captureTemplate, changeClientPlan, clientsOverview, createClient, joinPlan, leaveClient, loadIntoClient, publicPlan, resendInvite, savePlan, setClientFree } from "@/server/domain/clients";
import { clientPlanOf } from "@/server/domain/clients/plan";
import { createCustomer } from "@/server/domain/customers";
import { addProspect } from "@/server/domain/outbound";
import { currentMrr } from "@/server/domain/platform/revenue";
import { acceptInvitation, inviteMember } from "@/server/domain/team";
import { ensureAutomations } from "@/server/automations/engine";
import { setBillingProviderForTests, type BillingProvider } from "@/server/integrations/billing";
import { actorFor, createOrgWithOwner, createUser } from "../support/factories";
import { createAgency } from "../support/agency";

type Checkout = Parameters<BillingProvider["createCheckout"]>[0];
let checkouts: Checkout[] = [];
let changes: unknown[] = [];
beforeEach(() => {
  checkouts = [];
  changes = [];
  resetPlanGateForTests();
  setBillingProviderForTests({
    isConfigured: () => true,
    ensureCustomer: async (o) => o.customerId ?? `cus_${o.id}`,
    createCheckout: async (o) => (checkouts.push(o), "https://stripe.test/c"),
    createPortal: async () => "https://stripe.test/p",
    parseWebhook: () => null,
    changePlan: async (...a) => (changes.push(["plan", ...a]), true),
    changeCustomPlan: async (...a) => void changes.push(["custom", ...a]),
  });
});
afterEach(() => {
  setBillingProviderForTests(null);
  resetPlanGateForTests();
});

const PLAN = { name: "Growth", price: "197", setup: "500", trialDays: "30", maxPeople: "2", includes: "Scheduling\nReviews" };
async function agencyWithPlan(over: Partial<typeof PLAN> & { selfServe?: boolean; templateId?: string } = {}) {
  const a = await createAgency(`Agency ${crypto.randomUUID().slice(0, 6)}`);
  const plan = await savePlan(a.actor, { ...PLAN, ...over });
  return { ...a, planId: plan.id };
}
const CLIENT = { name: "Maple Washing", ownerName: "Mia Maple", province: "PE", industries: ["exterior_cleaning" as const] };
const email = () => `c${crypto.randomUUID().slice(0, 8)}@client.test`;

async function join(inviteUrl: string, address: string) {
  const u = await createUser("Mia Maple", address);
  await acceptInvitation(u.id, address, inviteUrl.split("/invite/")[1]);
  return u;
}

describe("selling accounts to clients", () => {
  it("opens an account, starts the trial when the owner joins, and charges the agency's price with one setup fee", async () => {
    const a = await agencyWithPlan();
    const to = email();
    const c = await createClient(a.actor, { ...CLIENT, ownerEmail: to, planId: a.planId });
    expect(c.emailed).toBe(false);
    let [org] = await systemDb().select().from(organizations).where(eq(organizations.id, c.clientOrgId));
    // Not the platform owner's free business, and the clock hasn't started.
    expect(org).toMatchObject({ billingStatus: "trialing", trialEndsAt: null });
    expect((await clientsOverview(a.actor)).accounts[0]).toMatchObject({ state: "setup", priceCents: 19700, people: 0, inside: true });

    const mia = await join(c.inviteUrl, to);
    [org] = await systemDb().select().from(organizations).where(eq(organizations.id, c.clientOrgId));
    expect(Math.round((org.trialEndsAt!.getTime() - Date.now()) / 86400_000)).toBe(30);
    const owner = await actorFor(mia.id, c.clientOrgId);
    expect(owner.roleKey).toBe("owner");
    const p = await planOverview(owner);
    expect(p).toMatchObject({ people: 1, plan: { name: "Growth", cents: 19700 }, client: { maxPeople: 2, setupCents: 50000 } });
    await expect(choosePlan(owner, "squall_service_solo")).rejects.toThrow(/plan comes from/);

    await startSubscription(owner);
    expect(checkouts[0].custom).toEqual({ name: "Growth", cents: 19700, setupCents: 50000 });
    const cus = `cus_${c.clientOrgId}`;
    await applyBillingUpdate({ eventId: `evt_${crypto.randomUUID()}`, type: "customer.subscription.updated", organizationId: c.clientOrgId, customerId: cus, subscriptionId: "sub_1", status: "active", periodEnd: null, trialEnd: null }, {});
    expect(await clientsOverview(a.actor)).toMatchObject({ mrrCents: 19700, paying: 1 });
    // Team changes never move them to a Squall plan, and a later checkout leaves the setup fee out.
    expect(await syncPlan(c.clientOrgId)).toBe(false);
    await startSubscription(owner);
    expect(checkouts[1].custom!.setupCents).toBe(0);

    const mrr = await currentMrr();
    expect(mrr.byPlan.find((x) => x.key === "client")!.mrrCents).toBeGreaterThanOrEqual(19700);

    // A price change reaches Stripe, and raising the plan's own price later doesn't touch them.
    await changeClientPlan(a.actor, (await clientsOverview(a.actor)).accounts[0].id, { planId: a.planId, price: "150" });
    expect(changes).toEqual([["custom", "sub_1", { name: "Growth", cents: 15000 }]]);
    await savePlan(a.actor, { id: a.planId, ...PLAN, price: "999" });
    expect((await clientPlanOf(c.clientOrgId))!.cents).toBe(15000);
  });

  it("locks the account after the trial and holds the team to the plan's size", async () => {
    const a = await agencyWithPlan({ trialDays: "0" });
    const to = email();
    const c = await createClient(a.actor, { ...CLIENT, ownerEmail: to, planId: a.planId });
    const mia = await join(c.inviteUrl, to);
    expect((await billingStateOf(c.clientOrgId)).state.allowed).toBe(false);
    const owner = await actorFor(mia.id, c.clientOrgId);
    expect((await createCustomer(owner, { firstName: "X", lastName: "Y" })).ok).toBe(false);
    await setClientFree(a.actor, (await clientsOverview(a.actor)).accounts[0].id, true);
    const roles = await systemDb().query.roles.findMany({ where: (r, { eq }) => eq(r.organizationId, c.clientOrgId) });
    const tech = roles.find((r) => r.key === "technician")!;
    const second = email();
    const inv = await inviteMember.orThrow(owner, { email: second, name: "", roleId: tech.id });
    const third = await inviteMember(owner, { email: email(), name: "", roleId: tech.id });
    expect(third).toMatchObject({ ok: false, error: { message: expect.stringMatching(/covers 2 people/) } });
    await acceptInvitation((await createUser("Two", second)).id, second, inv.token);
  });

  it("only lets the Squall owner in: not other businesses, not callers at the agency", async () => {
    const a = await agencyWithPlan();
    const b = await createOrgWithOwner("Other Co");
    await expect(clientsOverview(b.actor)).rejects.toThrow();
    await expect(createClient(b.actor, { ...CLIENT, ownerEmail: email(), planId: a.planId })).rejects.toThrow();
    // Someone with every permission in the agency, but who isn't Squall staff.
    const caller = { ...a.actor, userId: (await createUser("Caller")).id };
    await expect(clientsOverview(caller)).rejects.toThrow(/Squall staff/);
    // Another agency can't use or change this one's plans.
    const z = await createAgency("Rival Agency");
    await expect(createClient(z.actor, { ...CLIENT, ownerEmail: email(), planId: a.planId })).rejects.toThrow(/not found/i);
    await expect(savePlan(z.actor, { id: a.planId, ...PLAN, price: "1" })).rejects.toThrow(/not found/i);
    // And the tables themselves are closed to every other business.
    const seen = await withTenant({ organizationId: b.organizationId, userId: null }, async (tx) => [...(await tx.select().from(clientPlans)), ...(await tx.select().from(clientAccounts)), ...(await tx.select().from(clientTemplates))]);
    expect(seen).toHaveLength(0);
  });

  it("copies setup and nothing private, with automations off", async () => {
    const a = await agencyWithPlan();
    const src = await createOrgWithOwner("Source Wash");
    // The platform owner runs the source business too.
    const [ownerRole] = await systemDb().query.roles.findMany({ where: (r, { eq, and }) => and(eq(r.organizationId, src.organizationId), eq(r.key, "owner")) });
    await expect(captureTemplate(a.actor, { name: "Starter", sourceOrgId: src.organizationId })).rejects.toThrow(/business you own/);
    await systemDb().insert(memberships).values({ organizationId: src.organizationId, userId: a.owner.id, roleId: ownerRole.id, status: "active" });
    await createCustomer.orThrow(src.actor, { firstName: "Private", lastName: "Person", email: "private@person.test" });
    await systemDb().insert(services).values({ organizationId: src.organizationId, name: "Chimney sweep", defaultPriceCents: 25000 });
    await systemDb().insert(webForms).values({ organizationId: src.organizationId, name: "Quote", publicId: `pub${crypto.randomUUID().slice(0, 10)}`, fields: [], settings: { title: "Get a quote", redirectUrl: "https://source.test/thanks" } });
    await systemDb().update(organizations).set({ settings: { invoiceDueDays: 21, googleReviewUrl: "https://g.page/r/source", paymentInstructions: "e-Transfer pay@source.test", vendingFeedToken: "secret-feed" } }).where(eq(organizations.id, src.organizationId));
    await ensureAutomations(src.organizationId);
    await systemDb().update(automations).set({ enabled: true }).where(eq(automations.organizationId, src.organizationId));

    const t = await captureTemplate(a.actor, { name: "Starter", sourceOrgId: src.organizationId });
    const [saved] = await systemDb().select().from(clientTemplates).where(eq(clientTemplates.id, t.id));
    const text = JSON.stringify(saved.data);
    for (const s of ["private@person.test", "secret-feed", "g.page", "pay@source.test", "source.test/thanks"]) expect(text).not.toContain(s);

    const c = await createClient(a.actor, { ...CLIENT, ownerEmail: email(), planId: a.planId, templateId: t.id });
    const svc = await systemDb().select().from(services).where(eq(services.organizationId, c.clientOrgId));
    const srcSvc = await systemDb().select().from(services).where(eq(services.organizationId, src.organizationId));
    expect(svc.map((s) => s.name).sort()).toEqual(srcSvc.map((s) => s.name).sort());
    expect(await systemDb().select().from(customers).where(eq(customers.organizationId, c.clientOrgId))).toHaveLength(0);
    const autos = await systemDb().select().from(automations).where(eq(automations.organizationId, c.clientOrgId));
    expect(autos.length).toBeGreaterThan(3);
    expect(autos.every((x) => !x.enabled && x.activeVersionId)).toBe(true);
    const versions = await systemDb().select({ org: automationVersions.organizationId }).from(automationVersions).innerJoin(automations, eq(automations.activeVersionId, automationVersions.id)).where(eq(automations.organizationId, c.clientOrgId));
    expect(versions.every((v) => v.org === c.clientOrgId)).toBe(true);
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, c.clientOrgId));
    expect(org.settings).toMatchObject({ invoiceDueDays: 21 });

    // Loading it again adds nothing, and changes to theirs survive.
    await systemDb().update(services).set({ defaultPriceCents: 1 }).where(and(eq(services.organizationId, c.clientOrgId), eq(services.name, "Chimney sweep")));
    const acc = (await clientsOverview(a.actor)).accounts[0];
    const added = await loadIntoClient(a.actor, acc.id, t.id);
    expect(Object.values(added).every((n) => n === 0)).toBe(true);
    expect((await systemDb().select().from(services).where(and(eq(services.organizationId, c.clientOrgId), eq(services.name, "Chimney sweep"))))[0].defaultPriceCents).toBe(1);
  });

  it("turns a won prospect into one account, and can leave only after the client has an owner", async () => {
    const a = await agencyWithPlan();
    const p = await addProspect.orThrow(a.actor, { company: "Maple Washing", phone: "9025550111" });
    await systemDb().update(outboundProspects).set({ stage: "won" }).where(eq(outboundProspects.id, p.id));
    const to = email();
    await createClient(a.actor, { ...CLIENT, ownerEmail: to, planId: a.planId, prospectId: p.id, price: "120", setup: "0" });
    await expect(createClient(a.actor, { ...CLIENT, ownerEmail: email(), planId: a.planId, prospectId: p.id })).rejects.toThrow(/already has an account/);
    const [acc] = (await clientsOverview(a.actor)).accounts;
    expect(acc).toMatchObject({ priceCents: 12000, setupCents: 0 });
    await expect(leaveClient(a.actor, acc.id)).rejects.toThrow(/lock everyone out/);
    const again = await resendInvite(a.actor, acc.id, false);
    await join(again.inviteUrl, to);
    await leaveClient(a.actor, acc.id);
    expect((await clientsOverview(a.actor)).accounts[0].inside).toBe(false);
    const t = await systemDb().insert(clientTemplates).values({ organizationId: a.organizationId, name: "T", data: {} as never }).returning();
    await expect(loadIntoClient(a.actor, acc.id, t[0].id)).rejects.toThrow(/no longer in this account/);
  });

  it("lets people join a shared plan by themselves, and only while it's shared", async () => {
    const a = await agencyWithPlan({ selfServe: true });
    const [plan] = await systemDb().select().from(clientPlans).where(eq(clientPlans.id, a.planId));
    expect((await publicPlan(plan.slug))!.p.priceCents).toBe(19700);
    const b = await createOrgWithOwner("Joined Myself");
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, b.organizationId));
    expect(await joinPlan(b.organizationId, b.owner.id, plan.slug)).toBe(true);
    expect((await clientPlanOf(b.organizationId))!.cents).toBe(19700);
    expect((await clientsOverview(a.actor)).accounts[0]).toMatchObject({ state: "trial", inside: false });
    await savePlan(a.actor, { id: a.planId, ...PLAN, selfServe: false });
    expect(await publicPlan(plan.slug)).toBeNull();
    const d = await createOrgWithOwner("Too Late");
    expect(await joinPlan(d.organizationId, d.owner.id, plan.slug)).toBe(false);
  });
});
