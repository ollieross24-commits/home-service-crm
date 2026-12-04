import { describe, expect, it } from "vitest";
import { forecastRevenue, monthPace } from "@/lib/forecast";

const months = (start: string, cents: number[]) =>
  cents.map((c, i) => {
    const [y, m] = start.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return { key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, cents: c };
  });

describe("forecastRevenue", () => {
  it("stays locked until three months of sales, ignoring empty months before the first", () => {
    const f = forecastRevenue(months("2026-01", [0, 0, 0, 500_000, 600_000]));
    expect(f).toEqual({ status: "locked", monthsHave: 2, monthsNeed: 3 });
    expect(forecastRevenue(months("2026-01", [500_000, 0, 0, 0, 600_000]))).toMatchObject({ status: "locked", monthsHave: 2 });
  });

  it("projects steady growth forward and starts the year at this month", () => {
    const f = forecastRevenue(months("2026-01", [200_000, 220_000, 242_000, 266_000, 293_000, 322_000]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.growth).toBeCloseTo(0.1, 2);
    expect(f.months[0].key).toBe("2026-07");
    expect(f.months).toHaveLength(12);
    expect(f.months[0].expected).toBeGreaterThan(322_000);
    expect(f.months[11].expected).toBeGreaterThan(f.months[0].expected);
    for (const m of f.months) expect(m.low).toBeLessThanOrEqual(m.expected), expect(m.high).toBeGreaterThanOrEqual(m.expected);
  });

  it("slows under a barrier, then jumps after breaking it", () => {
    // About $7k a month growing 8%: heads into the $10k owner-operator barrier.
    const f = forecastRevenue(months("2026-01", [500_000, 540_000, 583_000, 630_000, 680_000, 735_000]));
    if (f.status !== "ready") throw new Error("locked");
    const e = f.months.map((m) => m.expected);
    const rate = (i: number) => e[i] / e[i - 1] - 1;
    const near = e.findIndex((v) => v >= 820_000);
    const past = e.findIndex((v) => v >= 1_000_000);
    expect(near).toBeGreaterThan(0);
    expect(past).toBeGreaterThan(near);
    expect(rate(near + 1)).toBeLessThan(f.growth);
    expect(rate(past + 1)).toBeGreaterThan(f.growth * 1.5);
    const owner = f.barriers.find((b) => b.cents === 1_000_000)!;
    expect(owner.status).toBe("next");
    expect(owner.expectedIn).toBe(f.months[past].key);
  });

  it("marks barriers already broken and doesn't drag on them again", () => {
    const f = forecastRevenue(months("2026-01", [1_100_000, 1_200_000, 1_150_000, 1_250_000]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.barriers[0]).toMatchObject({ cents: 1_000_000, status: "broken", brokenIn: "2026-03" });
    expect(f.barriers[1]).toMatchObject({ cents: 2_500_000, status: "next" });
  });

  it("counts a wall they're already above but haven't held as breaking now", () => {
    const f = forecastRevenue(months("2026-01", [700_000, 800_000, 880_000, 960_000, 1_080_000]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.barriers[0]).toMatchObject({ cents: 1_000_000, status: "next", expectedIn: "2026-06" });
  });

  it("takes the season out with two years of history", () => {
    // Busy summers, dead winters, flat year to year.
    const year = [50_000, 50_000, 150_000, 600_000, 1_000_000, 1_200_000, 1_200_000, 1_000_000, 700_000, 300_000, 80_000, 50_000];
    const f = forecastRevenue(months("2025-01", [...year, ...year]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.seasonal).toBe(true);
    expect(Math.abs(f.growth)).toBeLessThan(0.02);
    const jul = f.months.find((m) => m.key.endsWith("-07"))!;
    const jan = f.months.find((m) => m.key.endsWith("-01"))!;
    expect(jul.expected).toBeGreaterThan(jan.expected * 3);
  });
});

describe("monthPace", () => {
  it("projects the month from the share gone", () => {
    expect(monthPace(1_000_000, 600_000, 0.5)).toMatchObject({ pace: 1_200_000, beaten: false });
    expect(monthPace(1_000_000, 600_000, 0.5).ahead).toBeCloseTo(0.2);
    expect(monthPace(500_000, 600_000, 0.5).beaten).toBe(true);
    expect(monthPace(1_000_000, 100_000, 0.1).early).toBe(true);
  });
});
