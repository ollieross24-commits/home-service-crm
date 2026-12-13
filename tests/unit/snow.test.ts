import { describe, expect, it } from "vitest";
import { hopMinutes, seasonOf } from "@/lib/snow";

describe("snow helpers", () => {
  it("names the winter a date is in", () => {
    expect(seasonOf("2026-12-14")).toBe("2026-27");
    expect(seasonOf("2027-02-03")).toBe("2026-27");
    expect(seasonOf("2027-06-30")).toBe("2026-27");
    expect(seasonOf("2027-07-01")).toBe("2027-28");
    expect(seasonOf("2099-12-31")).toBe("2099-00");
  });
  it("keeps drive time between 5 and 30 minutes", () => {
    expect(hopMinutes(0.1)).toBe(5);
    expect(hopMinutes(5)).toBe(10);
    expect(hopMinutes(80)).toBe(30);
  });
});
