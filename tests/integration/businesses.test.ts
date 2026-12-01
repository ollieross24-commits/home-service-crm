import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { listMyBusinesses, setupOrganization } from "@/server/domain/organizations";
import { createCustomer, listCustomers } from "@/server/domain/customers";
import { addMember, actorFor, createOrgWithOwner } from "../support/factories";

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

  it("an owner on a trial gets a trial for the extra business too", async () => {
    await createOrgWithOwner("Platform Owner");
    const o = await createOrgWithOwner("Paying Co");
    const { organizationId } = await setupOrganization(o.owner.id, { name: "Paying Vending", province: "PE", timezone: "America/Halifax", industries: ["vending"] }, { additional: true });
    const [v] = await systemDb().select().from(organizations).where(eq(organizations.id, organizationId));
    expect(v.billingStatus).toBe("trialing");
  });
});
