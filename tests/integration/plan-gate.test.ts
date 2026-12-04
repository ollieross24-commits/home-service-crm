import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { setBillingProviderForTests, type BillingProvider } from "@/server/integrations/billing";
import { resetPlanGateForTests } from "@/server/domain/billing/gate";
import { createCustomer } from "@/server/domain/customers";
import { setForecastPlan } from "@/server/domain/organizations";
import { saveMachine, saveProduct, saveSite } from "@/server/domain/vending/catalog";
import { createOrgWithOwner } from "../support/factories";

const on = { isConfigured: () => true } as unknown as BillingProvider;

async function endTrial(orgId: string) {
  await systemDb().update(organizations).set({ billingStatus: "trialing", trialEndsAt: new Date(Date.now() - 86400_000) }).where(eq(organizations.id, orgId));
}

afterEach(() => {
  setBillingProviderForTests(null);
  resetPlanGateForTests();
});

describe("free plan after the trial", () => {
  it("service: during the trial everything works; after it, records are view-only but settings and billing still save", async () => {
    const o = await createOrgWithOwner("Gate Washes");
    setBillingProviderForTests(on);
    resetPlanGateForTests();
    expect((await createCustomer(o.actor, { firstName: "Trial", lastName: "Customer" })).ok).toBe(true);

    await endTrial(o.organizationId);
    const r = await createCustomer(o.actor, { firstName: "After", lastName: "Trial" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/free trial has ended/);
    expect((await setForecastPlan(o.actor, { closedMonths: [1], changes: [] })).ok).toBe(true);

    // Without subscriptions switched on for the platform, nobody is limited.
    setBillingProviderForTests(null);
    resetPlanGateForTests();
    expect((await createCustomer(o.actor, { firstName: "No", lastName: "Billing" })).ok).toBe(true);
  });

  it("vending: one location stays free with its machines and stock; a second location needs the plan", async () => {
    const o = await createOrgWithOwner("Gate Vending", ["vending"]);
    setBillingProviderForTests(on);
    resetPlanGateForTests();
    await endTrial(o.organizationId);

    const site = await saveSite.orThrow(o.actor, { name: "Gym lobby" } as never);
    const siteId = (site as { id: string }).id;
    const m = await saveMachine.orThrow(o.actor, { name: "Drinks", kind: "drink", siteId } as never);
    expect((await saveMachine(o.actor, { id: (m as { id: string }).id, name: "Drinks 2", kind: "drink", siteId } as never)).ok).toBe(true);
    expect((await saveProduct(o.actor, { name: "Water", unitCost: "0.40", price: "2.00", caseSize: 24 } as never)).ok).toBe(true);

    const second = await saveSite(o.actor, { name: "Office" } as never);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.message).toMatch(/one vending location/);
    expect((await createCustomer(o.actor, { firstName: "Host", lastName: "Person" })).ok).toBe(false);
  });
});
