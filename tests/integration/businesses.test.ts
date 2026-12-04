import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { archiveBusiness, listMyBusinesses, setupOrganization } from "@/server/domain/organizations";
import { createCustomer, listCustomers } from "@/server/domain/customers";
import { addMember, actorFor, createOrgWithOwner } from "../support/factories";
import { billingStateOf, extraBusinessQuote, startSubscription } from "@/server/domain/billing";
import { setBillingProviderForTests } from "@/server/integrations/billing";

describe("separate businesses for one owner", () => {
  it("an owner adds a vending business; it's separate, uses its own home, and isn't charged if their main one isn't", async () => {
    const o = await createOrgWithOwner("Ross Washes"); // first business on the install → exempt
    await createCustomer.orThrow(o.actor, { firstName: "Jane", lastName: "Cleaning" } as never);
    const { organizationId } = await setupOrganization(o.owner.id, { name: "Island Vending", province: "PE", timezone: "America/Halifax", industries: ["vending"] }, { additional: true });
    const mine = await listMyBusinesses(o.owner.id);
    expect(mine.map((b) => [b.name, b.roleKey])).toEqual([["Ross Washes", "owner"], ["Island Vending", "owner"]]);
    const [v] = await systemDb().select().from(organizations).where(eq(organizations.id, organizationId));
    expect(v).toMatchObject({ industries: ["vending"], billingStatus: "exempt" });
    const vendingActor = await actorFor(o.owner.id, organizationId);
    expect(vendingActor.organizationId).toBe(organizationId);
    expect((await listCustomers(vendingActor)).rows).toHaveLength(0); // the cleaning business's customers aren't there
    expect((await listCustomers(o.actor)).rows).toHaveLength(1);
  });

  it("only owners can add a business; a normal second sign-up is still refused", async () => {
    const o = await createOrgWithOwner();
    const tech = await addMember(o.actor, "technician", "Tim Tech");
    await expect(setupOrganization(tech.user.id, { name: "Side Hustle", province: "PE", timezone: "America/Halifax" }, { additional: true })).rejects.toThrow(/Only business owners/);
    await expect(setupOrganization(o.owner.id, { name: "Again", province: "PE", timezone: "America/Halifax" })).rejects.toThrow(/already belong/);
  });

  it("an extra business is a secondary plan on the owner's paying business: shares its trial, needs the charge confirmed, keeps Stripe's count in step", async () => {
    await createOrgWithOwner("Platform Owner");
    const o = await createOrgWithOwner("Paying Co");
    // Billing off: no confirmation needed, still linked to the paying business.
    const { organizationId } = await setupOrganization(o.owner.id, { name: "Paying Vending", province: "PE", timezone: "America/Halifax", industries: ["vending"] }, { additional: true });
    const [v] = await systemDb().select().from(organizations).where(eq(organizations.id, organizationId));
    expect(v).toMatchObject({ billingStatus: "addon", billingParentId: o.actor.organizationId, trialEndsAt: null });
    const st = await billingStateOf(organizationId);
    expect(st.state).toMatchObject({ status: "addon", allowed: true });
    expect(st.parent?.id).toBe(o.actor.organizationId);

    const quantities: number[] = [];
    const checkouts: (number | undefined)[] = [];
    setBillingProviderForTests({
      isConfigured: () => true,
      ensureCustomer: async (x) => x.customerId ?? "cus_paying",
      createCheckout: async (x) => (checkouts.push(x.extraBusinesses), "https://checkout.stripe.test/sub"),
      createPortal: async () => "https://billing.stripe.test/portal",
      parseWebhook: () => null,
      extraBusinessPrice: async () => ({ amountCents: 1900, currency: "CAD", interval: "month" }),
      setExtraBusinesses: async (_sub, q) => void quantities.push(q),
    });
    try {
      expect(await extraBusinessQuote(o.owner.id)).toEqual({ charged: true, parentName: "Paying Co", price: { amountCents: 1900, currency: "CAD", interval: "month" } });
      await expect(setupOrganization(o.owner.id, { name: "Shine Detailing", province: "PE", timezone: "America/Halifax", industries: ["car_detailing"] }, { additional: true })).rejects.toThrow(/Confirm the extra business charge/);
      // Not subscribed yet: the extras go on the checkout.
      await startSubscription(o.actor);
      expect(checkouts).toEqual([1]);
      await systemDb().update(organizations).set({ billingSubscriptionId: "sub_paying", billingStatus: "active" }).where(eq(organizations.id, o.actor.organizationId));
      const second = await setupOrganization(o.owner.id, { name: "Shine Detailing", province: "PE", timezone: "America/Halifax", industries: ["car_detailing"] }, { additional: true, confirmCharge: true });
      expect(quantities).toEqual([2]);
      // The extra business follows the paying business: when that lapses, both are blocked.
      await systemDb().update(organizations).set({ billingStatus: "canceled" }).where(eq(organizations.id, o.actor.organizationId));
      expect((await billingStateOf(second.organizationId)).state.allowed).toBe(false);
      // An extra business is never subscribed on its own.
      const extraOwner = await actorFor(o.owner.id, second.organizationId);
      await expect(startSubscription(extraOwner)).rejects.toThrow(/extra business/);
      // The paying business can't be archived while it carries extras; archiving an extra lowers the count.
      await expect(archiveBusiness(o.actor)).rejects.toThrow(/Archive those first/);
      await archiveBusiness(extraOwner);
      expect(quantities).toEqual([2, 1]);
      expect((await listMyBusinesses(o.owner.id)).map((b) => b.name)).toEqual(["Paying Co", "Paying Vending"]);
      expect((await actorFor(o.owner.id, second.organizationId)).organizationId).not.toBe(second.organizationId);
    } finally {
      setBillingProviderForTests(null);
    }
  });
});
