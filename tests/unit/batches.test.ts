import { describe, expect, it } from "vitest";
import { batchInput, batchTimes, batchWords, type Batches } from "@/lib/batches";

const TZ = "America/Halifax";
const b = (v: Partial<Batches>): Batches => ({ size: 10, every: "1h", working: false, ...v });
const iso = (from: string, people: number, v: Partial<Batches>) => batchTimes(new Date(from), people, b(v), TZ).map((d) => d.toISOString());

describe("when batches go", () => {
  it("makes as many as it takes, the first one right away", () => {
    expect(iso("2026-01-05T15:00:00Z", 25, {})).toEqual(["2026-01-05T15:00:00.000Z", "2026-01-05T16:00:00.000Z", "2026-01-05T17:00:00.000Z"]);
    expect(iso("2026-01-05T15:00:00Z", 10, {})).toHaveLength(1);
    expect(iso("2026-01-05T15:00:00Z", 0, {})).toEqual([]);
    expect(iso("2026-01-05T15:00:00Z", 20, { every: "15m" })[1]).toBe("2026-01-05T15:15:00.000Z");
  });

  it("stays inside working hours, and carries on the next working day", () => {
    // Friday 3 PM in Halifax: 3, 4, then Monday at 9.
    expect(iso("2026-01-09T19:00:00Z", 30, { working: true })).toEqual(["2026-01-09T19:00:00.000Z", "2026-01-09T20:00:00.000Z", "2026-01-12T13:00:00.000Z"]);
    // Started on a Saturday night.
    expect(iso("2026-01-11T02:00:00Z", 5, { working: true })).toEqual(["2026-01-12T13:00:00.000Z"]);
  });

  it("keeps the same clock time from day to day, over a weekend and when the clocks change", () => {
    expect(iso("2026-01-09T19:00:00Z", 30, { every: "1d", working: true })).toEqual(["2026-01-09T19:00:00.000Z", "2026-01-12T19:00:00.000Z", "2026-01-13T19:00:00.000Z"]);
    expect(iso("2026-03-07T14:00:00Z", 20, { every: "1d" })).toEqual(["2026-03-07T14:00:00.000Z", "2026-03-08T13:00:00.000Z"]);
  });

  it("refuses sizes that make no sense, and says a plan in words", () => {
    for (const size of [0, 1.5, 1001, "", "x"]) expect(batchInput.safeParse({ size, every: "1h" }).success).toBe(false);
    expect(batchInput.safeParse({ size: 5, every: "1s" }).success).toBe(false);
    expect(batchWords(b({ size: 25, working: true }))).toBe("25 every hour, Monday to Friday from 9 to 5");
    expect(batchWords(b({ every: "7d" }))).toBe("10 every week");
  });
});
