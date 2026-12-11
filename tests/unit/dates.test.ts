import { describe, expect, it } from "vitest";
import { isIsoDay, shiftIsoDay } from "@/lib/dates";

describe("dates in links", () => {
  it("accepts only real YYYY-MM-DD dates", () => {
    expect(isIsoDay("2026-12-10")).toBe(true);
    expect(isIsoDay("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-30", "2027-02-29", "2026-13-01", "2026-12-32", "2026-1-5", "12/10/2026", "", "0001-01-01", undefined, ["2026-12-10"]]) {
      expect(isIsoDay(bad)).toBe(false);
    }
  });

  it("steps across months, years and clock changes by whole days", () => {
    expect(shiftIsoDay("2026-12-10", 1)).toBe("2026-12-11");
    expect(shiftIsoDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftIsoDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftIsoDay("2026-03-08", 1)).toBe("2026-03-09"); // clocks go forward in Halifax that night
    expect(shiftIsoDay("2026-11-01", -1)).toBe("2026-10-31");
  });
});
