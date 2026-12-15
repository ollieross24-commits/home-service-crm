import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { addresses, organizations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { updateCompanyProfile } from "@/server/domain/organizations";
import { orgArea } from "@/server/domain/weather";
import { pinJobAddress } from "@/server/domain/weather/pins";
import { setGeocoderForTests, type Place } from "@/server/integrations/geocoding";
import { businessSlot, createOrgWithOwner } from "../support/factories";

const at = (lat: number, lng: number): Place => ({ label: "x", line1: null, city: null, province: null, postalCode: null, country: "CA", lat, lng });
afterEach(() => setGeocoderForTests(null));

describe("weather follows the business address, and each job its own", () => {
  it("the area is the business's own address, remembered, and re-found when the address changes", async () => {
    const o = await createOrgWithOwner("Home Co");
    let found = at(46.2382, -63.1311); // Charlottetown
    let lookups = 0;
    setGeocoderForTests({ name: "t", search: async () => (lookups++, [found]), reverse: async () => null });
    const set = (line1: string, city: string) => updateCompanyProfile(o.actor, { name: "Home Co", province: "PE", country: "CA", timezone: "America/Halifax", addressLine1: line1, city } as never);
    expect((await set("1 Water St", "Charlottetown")).ok).toBe(true);
    const area = () => withSystemTenant({ organizationId: o.organizationId }, (tx) => orgArea(tx, o.organizationId));
    expect((await area())?.key).toBeTruthy();
    const first = await area();
    expect(lookups).toBe(1); // found once, then remembered
    const [row] = await systemDb().select({ lat: organizations.lat }).from(organizations).where(eq(organizations.id, o.organizationId));
    expect(row.lat).toBeCloseTo(46.2382, 3);

    found = at(44.6488, -63.5752); // moved to Halifax
    expect((await set("5 Barrington St", "Halifax")).ok).toBe(true);
    const second = await area();
    expect(second?.key).not.toBe(first?.key);
  });

  it("a job whose address was typed by hand gets its own point, so it's forecast where it is", async () => {
    const o = await createOrgWithOwner("Travel Co");
    const c = await createCustomer(o.actor, { firstName: "Far", lastName: "Away", address: { line1: "9 Far Rd", city: "Moncton", province: "NB", postalCode: "", country: "CA" } } as never);
    if (!c.ok) throw new Error(c.error.message);
    const j = await createJob(o.actor, { customerId: c.data.id, addressId: c.data.addressId, items: [{ name: "Wash", quantity: 1, unitPriceCents: 10_000 }], startsAt: businessSlot().toISOString() } as never);
    if (!j.ok) throw new Error(j.error.message);
    setGeocoderForTests({ name: "t", search: async () => [at(46.0878, -64.7782)], reverse: async () => null });
    await pinJobAddress(o.organizationId, j.data.id);
    const [a] = await systemDb().select({ lat: addresses.lat, lng: addresses.lng }).from(addresses).where(eq(addresses.id, c.data.addressId as string));
    expect(a.lat).toBeCloseTo(46.0878, 3);
  });
});
