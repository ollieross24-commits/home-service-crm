import { describe, expect, it } from "vitest";
import { detailingPriced, detailingPrices, guessSize, priceVehicle, sizePrice, vehicleName } from "@/lib/detailing";

const full = { id: "s1", name: "Full Detail", basePriceCents: 20000 };
const wash = { id: "s2", name: "Maintenance Wash", basePriceCents: 6000 };

describe("detailing prices by vehicle size", () => {
  it("uses each size's own price, else steps up from the car (or base) price", () => {
    const p = detailingPrices({ services: { s1: { car: 25000, large_suv: 35000 } }, extras: { pet_hair: 5000 } as never });
    expect(sizePrice(p, full, "car")).toBe(25000);
    expect(sizePrice(p, full, "large_suv")).toBe(35000);
    expect(sizePrice(p, full, "small_suv")).toBe(28800); // 250 × 1.15 = 287.50 → $288
    expect(sizePrice(p, wash, "oversize")).toBe(9000); // base 60 × 1.5
    const q = priceVehicle(p, [full, wash], "large_suv", ["pet_hair", "odour"]);
    expect(q.lines.map((l) => [l.name, l.unitCents])).toEqual([
      ["Full Detail", 35000],
      ["Maintenance Wash", 7800],
      ["Pet hair removal", 5000],
    ]); // odour has no price, so it isn't charged
    expect(q.totalCents).toBe(47800);
    expect(detailingPriced(p)).toBe(true);
    expect(detailingPriced(detailingPrices())).toBe(false);
  });

  it("guesses the size from the make and model", () => {
    expect(guessSize("Honda", "Civic")).toBe("car");
    expect(guessSize("Toyota", "RAV4")).toBe("small_suv");
    expect(guessSize("Ford", "F-150")).toBe("large_suv");
    expect(guessSize("Chevrolet", "Suburban")).toBe("oversize");
    expect(guessSize("Ford", "Transit Connect")).toBe("small_suv");
    expect(guessSize("Ram", "2500")).toBe("oversize");
    expect(vehicleName({ year: 2021, make: "Mazda", model: "CX-5", color: "Red" })).toBe("2021 Mazda CX-5 (Red)");
    expect(vehicleName({})).toBe("Vehicle");
  });
});
