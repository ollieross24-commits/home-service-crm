import { describe, expect, it } from "vitest";
import { easterSunday, peiStatutoryHolidays, statutoryHolidays } from "@/lib/holidays";

describe("holidays", () => {
  it("computes Easter Sunday", () => {
    expect(easterSunday(2026)).toEqual({ month: 4, day: 5 });
    expect(easterSunday(2027)).toEqual({ month: 3, day: 28 });
    expect(easterSunday(2025)).toEqual({ month: 4, day: 20 });
  });

  it("lists PEI statutory holidays for 2027", () => {
    const h = Object.fromEntries(peiStatutoryHolidays(2027).map((x) => [x.name, x.date]));
    expect(h["Islander Day"]).toBe("2027-02-15");
    expect(h["Good Friday"]).toBe("2027-03-26");
    expect(h["Labour Day"]).toBe("2027-09-06");
    expect(h["Christmas Day"]).toBe("2027-12-25");
    expect(Object.keys(h)).toHaveLength(8);
  });

  it("returns null for provinces not configured", () => {
    expect(statutoryHolidays("ON", 2027)).toBeNull();
  });
});
