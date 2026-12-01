import { describe, expect, it } from "vitest";
import { termEnd, visitDates, visitsPerYear } from "@/lib/plan-schedule";

describe("plan schedule", () => {
  it("twice a year for 12 months = 2 visits", () => {
    expect(visitDates("2027-04-15", termEnd("2027-04-15", 12), "twice_per_year")).toEqual(["2027-04-15", "2027-10-15"]);
  });
  it("monthly starting Jan 31 doesn't drift", () => {
    const d = visitDates("2027-01-31", termEnd("2027-01-31", 4), "monthly");
    expect(d).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("biweekly over 8 weeks", () => {
    expect(visitDates("2027-05-03", "2027-06-28", "biweekly")).toEqual(["2027-05-03", "2027-05-17", "2027-05-31", "2027-06-14"]);
  });
  it("three times a year and quarterly", () => {
    expect(visitDates("2027-03-01", termEnd("2027-03-01", 12), "three_per_year")).toHaveLength(3);
    expect(visitDates("2027-03-01", termEnd("2027-03-01", 12), "quarterly")).toHaveLength(4);
    expect(visitDates("2027-03-01", termEnd("2027-03-01", 24), "annually")).toEqual(["2027-03-01", "2028-03-01"]);
  });
  it("custom every 10 days", () => {
    expect(visitDates("2027-06-01", "2027-07-01", "custom", 10, "days")).toEqual(["2027-06-01", "2027-06-11", "2027-06-21"]);
    expect(() => visitDates("2027-06-01", "2027-07-01", "custom")).toThrow();
  });
  it("annualizes", () => {
    expect(visitsPerYear("twice_per_year")).toBe(2);
    expect(visitsPerYear("biweekly")).toBe(26);
    expect(visitsPerYear("custom", 3, "months")).toBe(4);
  });
});
