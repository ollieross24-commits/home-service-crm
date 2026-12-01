import { describe, expect, it } from "vitest";
import { setChargeTax } from "@/server/domain/organizations";
import { resolveServiceTax } from "@/server/domain/pricebook";
import { createCustomer } from "@/server/domain/customers";
import { createInvoice, getInvoice } from "@/server/domain/invoices";
import { createOrgWithOwner } from "../support/factories";

describe("tax switch", () => {
  it("new documents get 15% tax by default; switching it off means no tax; each document can still choose", async () => {
    const o = await createOrgWithOwner();
    expect((await resolveServiceTax(o.actor)).defaultRateBps).toBe(1500);
    await setChargeTax.orThrow(o.actor, { chargeTax: false });
    expect((await resolveServiceTax(o.actor)).defaultRateBps).toBeNull();
    const c = await createCustomer.orThrow(o.actor, { firstName: "T", lastName: "X" } as never);
    const line = { serviceId: null, name: "Windows", quantity: 1, unitPriceCents: 20000, optional: false, selected: true };
    const noTax = await createInvoice.orThrow(o.actor, { customerId: c.id, items: [{ ...line, taxRateBps: null }] } as never);
    const withTax = await createInvoice.orThrow(o.actor, { customerId: c.id, items: [{ ...line, taxRateBps: 1500 }] } as never);
    expect((await getInvoice(o.actor, noTax.id)).invoice).toMatchObject({ taxCents: 0, totalCents: 20000 });
    expect((await getInvoice(o.actor, withTax.id)).invoice).toMatchObject({ taxCents: 3000, totalCents: 23000 });
  });
});
