import { describe, expect, it } from "vitest";
import { createCustomer } from "@/server/domain/customers";
import { getEstimate } from "@/server/domain/estimates";
import { deleteVehicle, getDetailingPricing, listVehicles, quoteVehicle, saveDetailingPrices, saveVehicle } from "@/server/domain/detailing";
import { tradeSetupFacts } from "@/server/domain/trades";
import { systemDb } from "@/server/db/client";
import { addMember, createOrgWithOwner } from "../support/factories";

describe("car detailing", () => {
  it("prices a vehicle by its size and turns it into a quote", async () => {
    const o = await createOrgWithOwner("Shine Co", ["car_detailing"]);
    const { services, prices } = await getDetailingPricing(o.actor);
    expect(services.map((s) => s.name)).toEqual(expect.arrayContaining(["Full Detail", "Interior Detail"]));
    expect(await tradeSetupFacts(systemDb() as never, o.organizationId, ["car_detailing"])).toEqual({ vehiclePriced: false });

    const full = services.find((s) => s.name === "Full Detail")!;
    const inside = services.find((s) => s.name === "Interior Detail")!;
    await saveDetailingPrices.orThrow(o.actor, { services: { [full.id]: { car: 25000, large_suv: 35000 } }, extras: { ...prices.extras, pet_hair: 5000 } });
    expect(await tradeSetupFacts(systemDb() as never, o.organizationId, ["car_detailing"])).toEqual({ vehiclePriced: true });

    const c = await createCustomer.orThrow(o.actor, { firstName: "Vic", lastName: "Van" } as never);
    const truck = await saveVehicle.orThrow(o.actor, { customerId: c.id, year: 2022, make: "Ford", model: "F-150", plate: "abc 123" });
    expect(truck.size).toBe("large_suv"); // guessed from the model
    const v = (await listVehicles(o.actor, { customerId: c.id }))[0].vehicle;
    expect(v.plate).toBe("ABC 123");

    const q = await quoteVehicle.orThrow(o.actor, { vehicleId: truck.id, serviceIds: [full.id, inside.id], extras: ["pet_hair", "odour"] });
    const est = await getEstimate(o.actor, q.estimateId);
    const items = (est as unknown as { items: { name: string; unitPriceCents: number }[] }).items;
    expect(items.map((i) => [i.name, i.unitPriceCents])).toEqual([
      ["Full Detail", 35000],
      ["Interior Detail", expect.any(Number)],
      ["Pet hair removal", 5000],
    ]);
    expect(q.totalCents).toBe(35000 + items[1].unitPriceCents + 5000);

    await deleteVehicle.orThrow(o.actor, { id: truck.id });
    expect(await listVehicles(o.actor)).toEqual([]);
  });

  it("keeps businesses apart and checks permissions", async () => {
    const a = await createOrgWithOwner("A Detail", ["car_detailing"]);
    const b = await createOrgWithOwner("B Detail", ["car_detailing"]);
    const c = await createCustomer.orThrow(a.actor, { firstName: "Ann" } as never);
    expect((await saveVehicle(b.actor, { customerId: c.id, make: "Honda" })).ok).toBe(false);
    const v = await saveVehicle.orThrow(a.actor, { customerId: c.id, make: "Honda", model: "Civic" });
    expect(await listVehicles(b.actor)).toEqual([]);
    expect((await quoteVehicle(b.actor, { vehicleId: v.id, serviceIds: [(await getDetailingPricing(b.actor)).services[0].id] })).ok).toBe(false);
    const { services } = await getDetailingPricing(b.actor);
    expect((await saveDetailingPrices(a.actor, { services: { [services[0].id]: { car: 100 } }, extras: { pet_hair: 0, heavy_soil: 0, odour: 0, stains: 0 } })).ok).toBe(false);
    const tech = await addMember(a.actor, "technician", "Ted Tech");
    expect((await saveDetailingPrices(tech.actor, { services: {}, extras: { pet_hair: 0, heavy_soil: 0, odour: 0, stains: 0 } })).ok).toBe(false);
  });
});
