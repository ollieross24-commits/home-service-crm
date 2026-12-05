import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations, platformAudit, session, user } from "@/server/db/schema";
import { setBillingProviderForTests, type BillingProvider } from "@/server/integrations/billing";
import { resetPlanGateForTests } from "@/server/domain/billing/gate";
import { createCustomer } from "@/server/domain/customers";
import { isPlatformOwner, staffRole } from "@/server/domain/platform";
import { createDemoBusiness } from "@/server/domain/platform/demo";
import {
  addStaff,
  changeStaffRole,
  extendTrial,
  getBusiness,
  listBusinesses,
  listPeople,
  platformOverview,
  removeDiscount,
  removeStaff,
  setBanned,
  setComped,
  setDiscount,
  setSuspended,
  updateBusiness,
} from "@/server/domain/platform/admin";
import { setupOrganization } from "@/server/domain/organizations";
import { resetRevenueCacheForTests, revenueReport } from "@/server/domain/platform/revenue";
import { actorFor, createOrgWithOwner, createUser } from "../support/factories";

afterEach(() => {
  setBillingProviderForTests(null);
  resetRevenueCacheForTests();
  resetPlanGateForTests();
});

async function customerBusiness(name: string) {
  const u = await createUser(`${name} Owner`);
  const { organizationId } = await setupOrganization(u.id, { name, province: "PE", timezone: "America/Halifax", industries: ["exterior_cleaning"] });
  return { owner: u, organizationId, actor: await actorFor(u.id, organizationId) };
}

describe("Squall admin console", () => {
  it("staff roles decide who can do what; ordinary owners and demo owners aren't staff", async () => {
    const platform = await createOrgWithOwner("Squall HQ"); // first business: its owner becomes the Squall owner
    expect(await staffRole(platform.owner.id)).toBe("owner");
    const shop = await customerBusiness("Shop Washes");
    expect(await staffRole(shop.owner.id)).toBeNull();
    await expect(listBusinesses(shop.actor)).rejects.toThrow(/Squall staff/);

    // Opening a demo no longer makes someone the platform owner, and their next business isn't free.
    await createDemoBusiness(shop.owner.id);
    expect(await isPlatformOwner(shop.actor)).toBe(false);
    const { organizationId: second } = await setupOrganization(shop.owner.id, { name: "Shop Two", province: "PE", timezone: "America/Halifax", industries: ["vending"] }, { additional: true });
    const [two] = await systemDb().select({ s: organizations.billingStatus }).from(organizations).where(eq(organizations.id, second));
    expect(two.s).toBe("addon"); // billed on the first business's subscription, never free

    // Support can edit and extend trials but not ban; admins can't make owners; Squall always keeps an owner.
    const helper = await createUser("Helper Person", `helper-${Date.now()}@example.com`);
    await addStaff(platform.actor, helper.email, "support");
    const h = { userId: helper.id };
    await updateBusiness(h, shop.organizationId, { name: "Shop Washes Ltd", email: "hi@shop.test", adminNote: "Called about pricing" });
    const end = await extendTrial(h, shop.organizationId, 30);
    expect(end.getTime()).toBeGreaterThan(Date.now() + 40 * 86400_000);
    await expect(setBanned(h, shop.owner.id, true, "spam")).rejects.toThrow(/role can't/);
    await changeStaffRole(platform.actor, helper.id, "admin");
    await expect(addStaff(h, (await createUser("Another")).email, "owner")).rejects.toThrow(/owner can give/);
    await expect(changeStaffRole(platform.actor, platform.owner.id, "viewer")).rejects.toThrow(/at least one owner/);
    await expect(removeStaff(h, platform.owner.id)).rejects.toThrow(/owner can remove/);

    const rows = await listBusinesses(platform.actor, { q: "Shop Washes Ltd" });
    expect(rows).toHaveLength(1);
    expect(rows[0].people).toBe(1);
    expect(rows[0].owner).toMatch(/Shop Washes Owner/);
    const people = await listPeople(platform.actor, { q: "Shop Washes Owner" });
    expect(people[0].businesses).toMatch(/Shop Washes Ltd/);

    const b = await getBusiness(platform.actor, shop.organizationId);
    expect(b.members[0].email).toBe(shop.owner.email);
    expect(b.org).toMatchObject({ name: "Shop Washes Ltd", adminNote: "Called about pricing" });
    expect(b.history.map((x) => x.action)).toEqual(expect.arrayContaining(["business.edit", "business.extend_trial"]));
  });

  it("comp, discounts, suspension and bans", async () => {
    const platform = await createOrgWithOwner("Squall HQ");
    const shop = await customerBusiness("Comp Washes");
    const coupons: unknown[] = [];
    setBillingProviderForTests({ isConfigured: () => true, setDiscount: async (o: unknown) => (coupons.push(o), "coupon_123") } as unknown as BillingProvider);
    resetPlanGateForTests();

    await setDiscount(platform.actor, shop.organizationId, { percent: "25", months: "6", note: "Early customer" });
    let [o] = await systemDb().select().from(organizations).where(eq(organizations.id, shop.organizationId));
    expect(o).toMatchObject({ discountPercent: 25, discountNote: "Early customer", billingCouponId: "coupon_123" });
    expect(coupons[0]).toMatchObject({ percent: 25, months: 6, subscriptionId: null });
    await removeDiscount(platform.actor, shop.organizationId);
    [o] = await systemDb().select().from(organizations).where(eq(organizations.id, shop.organizationId));
    expect(o.discountPercent).toBeNull();

    await setComped(platform.actor, shop.organizationId, true);
    [o] = await systemDb().select().from(organizations).where(eq(organizations.id, shop.organizationId));
    expect(o.billingStatus).toBe("comped");
    // A comped business is never limited, even after its old trial date.
    expect((await createCustomer(shop.actor, { firstName: "Free", lastName: "Customer" })).ok).toBe(true);
    expect((await platformOverview(platform.actor)).counts.comped).toBeGreaterThanOrEqual(1);

    await expect(setSuspended(platform.actor, shop.organizationId, true, "")).rejects.toThrow(/why/);
    await setSuspended(platform.actor, shop.organizationId, true, "Chargebacks");
    const r = await createCustomer(shop.actor, { firstName: "Blocked", lastName: "Customer" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/suspended by Squall: Chargebacks/);
    await setSuspended(platform.actor, shop.organizationId, false);
    expect((await createCustomer(shop.actor, { firstName: "Back", lastName: "Again" })).ok).toBe(true);
    await expect(setSuspended(platform.actor, platform.organizationId, true, "x")).rejects.toThrow(/platform owner/);

    await systemDb().insert(session).values({ token: `t-${Date.now()}`, userId: shop.owner.id, expiresAt: new Date(Date.now() + 86400_000) });
    await expect(setBanned(platform.actor, platform.owner.id, true, "x")).rejects.toThrow(/yourself/);
    await setBanned(platform.actor, shop.owner.id, true, "Fraud");
    const [u] = await systemDb().select().from(user).where(eq(user.id, shop.owner.id));
    expect(u.banReason).toBe("Fraud");
    expect(await systemDb().select().from(session).where(eq(session.userId, shop.owner.id))).toHaveLength(0);
    await setBanned(platform.actor, shop.owner.id, false);

    const log = await systemDb().select({ a: platformAudit.action }).from(platformAudit).where(eq(platformAudit.targetId, shop.organizationId));
    expect(log.map((l) => l.a)).toEqual(expect.arrayContaining(["business.discount", "business.discount_removed", "business.comp", "business.suspend", "business.unsuspend"]));
  });

  it("revenue: MRR and ARR from paying plans after discounts, income by month from Stripe, trial pipeline", async () => {
    const platform = await createOrgWithOwner("Squall HQ");
    const a = await customerBusiness("Paying One");
    const b = await customerBusiness("Paying Two");
    await customerBusiness("Still Trying");
    const db = systemDb();
    await db.update(organizations).set({ billingStatus: "active", billingCustomerId: "cus_a" }).where(eq(organizations.id, a.organizationId));
    await db.update(organizations).set({ billingStatus: "active", billingCustomerId: "cus_b", discountPercent: 50 }).where(eq(organizations.id, b.organizationId));
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10));
    setBillingProviderForTests({
      isConfigured: () => true,
      listPaidInvoices: async () => [
        { id: "in_1", customerId: "cus_a", amountCents: 3000, currency: "cad", paidAt: now },
        { id: "in_2", customerId: "cus_a", amountCents: 3000, currency: "cad", paidAt: lastMonth },
        { id: "in_3", customerId: "cus_b", amountCents: 1500, currency: "cad", paidAt: now },
      ],
    } as unknown as BillingProvider);

    const r = await revenueReport(platform.actor, now);
    // Solo plan is $30: one full price, one at half.
    expect(r.mrr).toMatchObject({ mrrCents: 4500, arrCents: 54000, paying: 2, discountCents: 1500, trialing: 1, pipelineCents: 3000 });
    expect(r.thisMonth).toBe(4500);
    expect(r.lastMonth).toBe(3000);
    expect(r.last12).toBe(7500);
    expect(r.top[0]).toMatchObject({ name: "Paying One", cents: 6000 });
    expect(r.history.at(-1)?.mrrCents).toBe(4500);
    await expect(revenueReport(a.actor)).rejects.toThrow(/Squall staff/);
  });
});
