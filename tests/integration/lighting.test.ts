import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { platformUsage } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { getEstimate } from "@/server/domain/estimates";
import { claimSatelliteView, estimateFromMeasurement, getLightingPrices, getMeasurement, listMeasurements, saveLightingPrices, saveMeasurement, satelliteUsage } from "@/server/domain/lighting";
import { DEFAULT_LIGHTING_PRICES, type LatLng } from "@/lib/lighting";
import { addMember, createOrgWithOwner } from "../support/factories";

const A: LatLng = [46.24, -63.13];
const east = (ft: number): LatLng => [A[0], A[1] + ft / (364_813.2 * Math.cos((A[0] * Math.PI) / 180))];
const PRICES = {
  ...DEFAULT_LIGHTING_PRICES,
  seasonal: { ...DEFAULT_LIGHTING_PRICES.seasonal, eave: 500, rake: 600, bush: 3000 },
  permanent: { ...DEFAULT_LIGHTING_PRICES.permanent, eave: 3500 },
  wastePct: 0,
  minimumCents: 50000,
};

afterEach(() => {
  delete process.env.ESRI_API_KEY;
  delete process.env.ESRI_MONTHLY_TILE_CAP;
});

describe("lighting measurements", () => {
  it("prices runs with the business's per-foot prices and turns them into a draft estimate", async () => {
    const o = await createOrgWithOwner("Glow Co", ["holiday_lighting"]);
    await saveLightingPrices.orThrow(o.actor, PRICES);
    expect((await getLightingPrices(o.actor)).seasonal.eave).toBe(500);
    const c = await createCustomer.orThrow(o.actor, { firstName: "Holly", lastName: "Berry" } as never);
    const { id, quote } = await saveMeasurement.orThrow(o.actor, {
      customerId: c.id,
      label: "12 Holly Lane",
      lat: A[0],
      lng: A[1],
      product: "seasonal",
      storeys: 1,
      runs: [
        { id: "a", type: "eave", points: [A, east(60)] },
        { id: "b", type: "rake", points: [A, east(20)], pitch: 6 },
        { id: "c", type: "bush", points: [], count: 2 },
      ],
    });
    expect(quote.lines.map((l) => [l.type, l.amount])).toEqual([["eave", 60], ["rake", 23], ["bush", 2]]);
    // 60×5 + 23×6 + 2×30 = 300 + 138 + 60 = $498, under the $500 minimum
    expect(quote.subtotalCents).toBe(49800);
    expect(quote.totalCents).toBe(50000);
    expect((await listMeasurements(o.actor)).map((m) => m.customerName)).toEqual(["Holly Berry"]);

    const { estimateId } = await estimateFromMeasurement.orThrow(o.actor, { id });
    const est = await getEstimate(o.actor, estimateId);
    expect(est.items.map((i) => [i.name, Number(i.quantity), i.unitPriceCents])).toEqual([
      ["Seasonal lights: eaves & gutter lines", 60, 500],
      ["Seasonal lights: peaks (sloped gable edges)", 23, 600],
      ["Seasonal lights: bushes", 2, 3000],
      ["Minimum job charge", 1, 200],
    ]);
    expect(est.items[0].serviceId).not.toBeNull(); // linked to the Christmas Lights service
    expect((await getMeasurement(o.actor, id)).estimateId).toBe(estimateId);
  });

  it("needs a customer or lead before quoting, and keeps measurements inside the business", async () => {
    const o = await createOrgWithOwner("Glow Two", ["holiday_lighting"]);
    const other = await createOrgWithOwner("Other Glow", ["holiday_lighting"]);
    const { id } = await saveMeasurement.orThrow(o.actor, { label: "Somewhere", runs: [{ id: "a", type: "eave", points: [A, east(10)] }] });
    expect((await estimateFromMeasurement(o.actor, { id })).ok).toBe(false);
    await expect(getMeasurement(other.actor, id)).rejects.toThrow(/not found/i);
    expect(await listMeasurements(other.actor)).toHaveLength(0);
    const foreign = await createCustomer.orThrow(other.actor, { firstName: "Not", lastName: "Mine" } as never);
    expect((await saveMeasurement(o.actor, { customerId: foreign.id, label: "x", runs: [] })).ok).toBe(false);
    // Technicians can't measure or quote (no estimates.create); prices are settings.
    const tech = await addMember(o.actor, "technician", "Tina Tech");
    expect((await saveMeasurement(tech.actor, { label: "x", runs: [] })).ok).toBe(false);
    expect((await saveLightingPrices(tech.actor, PRICES)).ok).toBe(false);
  });
});

describe("satellite imagery allowance", () => {
  it("falls back to the street map without a key, and stops handing out satellite views at the monthly cap", async () => {
    const may = new Date("2031-05-10T12:00:00Z");
    expect(await claimSatelliteView(may)).toMatchObject({ mode: "street", reason: "not_configured" });
    process.env.ESRI_API_KEY = "test-key";
    process.env.ESRI_MONTHLY_TILE_CAP = "120"; // two views
    expect((await claimSatelliteView(may)).mode).toBe("esri");
    const second = await claimSatelliteView(may);
    expect(second.mode).toBe("esri");
    expect(second.url).toContain("token=test-key");
    expect(await claimSatelliteView(may)).toMatchObject({ mode: "street", reason: "monthly_limit" });
    expect(await satelliteUsage(may)).toEqual({ tiles: 120, cap: 120 });
    // A new month starts again.
    expect((await claimSatelliteView(new Date("2031-06-01T00:00:00Z"))).mode).toBe("esri");
    await systemDb().delete(platformUsage).where(eq(platformUsage.key, "esri_tiles"));
  });
});
