import { describe, expect, it } from "vitest";
import { archLengthFt, distanceFt, hipFactor, lightingPrices, planLengthFt, priceRuns, rakeFactor, runAmount, treeFeet, type LatLng, type Run } from "@/lib/lighting";

// A point a given number of feet due east (1° of longitude at the equator is 364,813 ft on a 6,371,008.8 m sphere).
const A: LatLng = [46.24, -63.13];
const east = (ft: number): LatLng => [A[0], A[1] + ft / (364_813.2 * Math.cos((A[0] * Math.PI) / 180))];
const run = (r: Partial<Run> & Pick<Run, "type">): Run => ({ id: Math.random().toString(36), points: [], ...r });

describe("measuring from above", () => {
  it("measures traced lines along the earth's surface", () => {
    expect(distanceFt(A, east(100))).toBeCloseTo(100, 0);
    expect(planLengthFt([A, east(40), east(100)])).toBeCloseTo(100, 0);
    // 1 minute of latitude is about 6,076 ft (one nautical mile).
    expect(distanceFt([46, -63], [46 + 1 / 60, -63])).toBeCloseTo(6076, -1);
  });

  it("corrects sloped runs with the roof pitch", () => {
    expect(rakeFactor(6)).toBeCloseTo(1.118, 3);
    expect(rakeFactor(12)).toBeCloseTo(Math.SQRT2, 6);
    expect(rakeFactor(0)).toBe(1);
    expect(hipFactor(6)).toBeCloseTo(1.0607, 4);
    expect(runAmount(run({ type: "rake", points: [A, east(20)], pitch: 6 }))).toBeCloseTo(22.36, 1);
    expect(runAmount(run({ type: "eave", points: [A, east(20)], pitch: 12 }))).toBeCloseTo(20, 1); // level runs ignore pitch
  });

  it("works out arch length from width and height", () => {
    expect(archLengthFt(10, 0)).toBe(10);
    expect(archLengthFt(10, 5)).toBeCloseTo((Math.PI * 10) / 2, 6); // half circle
    expect(archLengthFt(10, 9)).toBeCloseTo((Math.PI * 10) / 2, 6); // capped at a half circle
    expect(archLengthFt(10, 2)).toBeCloseTo(11.0, 1);
    expect(runAmount(run({ type: "arch", points: [A, east(8)], heightFt: 2 }))).toBeCloseTo(archLengthFt(8, 2), 1);
    expect(runAmount(run({ type: "arch", points: [], widthFt: 8, heightFt: 2 }))).toBeCloseTo(archLengthFt(8, 2), 6);
  });

  it("counts vertical runs, trees and items", () => {
    expect(runAmount(run({ type: "vertical", heightFt: 18, count: 2 }))).toBe(36);
    expect(runAmount(run({ type: "vertical" }))).toBe(10);
    expect(treeFeet(10)).toBe(15);
    expect(runAmount(run({ type: "tree", heightFt: 10, wrap: "canopy", count: 2 }))).toBe(80);
    expect(runAmount(run({ type: "bush", count: 3 }))).toBe(3);
  });
});

describe("pricing", () => {
  const prices = lightingPrices({
    seasonal: { eave: 400, ridge: 400, rake: 500, hip: 500, arch: 600, vertical: 450, ground: 300, tree: 200, bush: 2500, wreath: 4000 },
    permanent: { eave: 3000 } as never,
    storeyExtraPct: 10,
    steepExtraPct: 20,
    wastePct: 5,
    minimumCents: 25000,
  });

  it("adds waste, storey and steep extras, groups by run type and rounds up to whole feet", () => {
    const q = priceRuns(
      [
        run({ type: "eave", points: [A, east(50)] }),
        run({ type: "eave", points: [A, east(50)] }),
        run({ type: "rake", points: [A, east(20)], pitch: 9 }),
        run({ type: "bush", count: 2 }),
      ],
      "seasonal",
      prices,
      2,
    );
    expect(q.lines.map((l) => [l.type, l.amount, l.unit])).toEqual([
      ["eave", 105, "ft"],
      ["rake", 27, "ft"], // 20 ft × 1.25 (9/12) × 1.05 waste = 26.25 → 27
      ["bush", 2, "each"],
    ]);
    expect(q.lines[0].unitCents).toBe(440); // 4.00 + 10% for two storeys
    expect(q.lines[1].unitCents).toBe(650); // 5.00 + 10% storeys + 20% steep
    expect(q.lines[2].totalCents).toBe(5000); // bushes: no waste, no storey extra
    expect(q.feet).toBe(132);
    expect(q.totalCents).toBe(q.subtotalCents);
  });

  it("tops up to the minimum job price and prices permanent lights separately", () => {
    const small = priceRuns([run({ type: "eave", points: [A, east(10)] })], "seasonal", prices);
    expect(small.subtotalCents).toBe(11 * 400);
    expect(small.totalCents).toBe(25000);
    expect(small.minimumTopUpCents).toBe(25000 - 4400);
    const perm = priceRuns([run({ type: "eave", points: [A, east(100)] })], "permanent", prices);
    expect(perm.lines[0]).toMatchObject({ amount: 105, unitCents: 3000 });
    expect(priceRuns([], "seasonal", prices).totalCents).toBe(0); // no minimum on an empty quote
  });
});
