import { describe, expect, it } from "vitest";
import { axis, bucketLabel, bucketsOf, change, readDays } from "@/lib/outbound-reports";

describe("outbound report helpers", () => {
  it("covers every day once, whatever the length", () => {
    for (const days of [7, 30, 90, 365] as const) {
      const b = bucketsOf("2025-12-25", days);
      expect(b[0].from).toBe("2025-12-25");
      expect(b.reduce((n, x) => n + (Date.parse(x.to) - Date.parse(x.from)) / 86_400_000, 0)).toBe(days);
      b.slice(1).forEach((x, i) => expect(x.from).toBe(b[i].to));
    }
    expect(bucketsOf("2025-12-25", 365)).toHaveLength(13);
  });
  it("names them", () => {
    expect(bucketLabel({ from: "2026-12-24", to: "2026-12-25" }, 7, true)).toBe("Thu");
    expect(bucketLabel({ from: "2026-12-24", to: "2026-12-31" }, 90)).toMatch(/24 to .*30/);
    expect(bucketLabel({ from: "2026-12-01", to: "2027-01-01" }, 365)).toBe("December 2026");
  });
  it("keeps the axis round and high enough", () => {
    expect(axis(0)).toEqual([0, 1]);
    expect(axis(1)).toEqual([0, 1]);
    expect(axis(7)).toEqual([0, 5, 10]);
    expect(axis(42)).toEqual([0, 20, 40, 60]);
    for (const m of [1, 2, 3, 9, 11, 99, 101, 12_345, 999_999]) {
      const t = axis(m);
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(m);
      expect(t.length).toBeLessThanOrEqual(5);
    }
  });
  it("compares, and says nothing when there's nothing to compare", () => {
    expect(change(12, 10)).toEqual({ text: "+20%", up: true });
    expect(change(5, 10)).toEqual({ text: "−50%", up: false });
    expect(change(5, 0)).toBeNull();
    expect(readDays("90")).toBe(90);
    expect(readDays("9999")).toBe(30);
  });
});
