import { describe, expect, it } from "vitest";
import { computeTotals, formatMoney, parseMoneyToCents } from "@/lib/money";

describe("money parsing & formatting", () => {
  it("parses dollar strings to cents", () => {
    expect(parseMoneyToCents("250")).toBe(25000);
    expect(parseMoneyToCents("$1,234.5")).toBe(123450);
    expect(parseMoneyToCents("0.05")).toBe(5);
    // forgiving: extra decimals round, no need to type .00
    expect(parseMoneyToCents("12.345")).toBe(1235);
    expect(parseMoneyToCents("12.344")).toBe(1234);
    expect(parseMoneyToCents("250.")).toBe(25000);
    expect(parseMoneyToCents(".5")).toBe(50);
    expect(parseMoneyToCents("$ 1 250")).toBe(125000);
    expect(parseMoneyToCents("-")).toBeNull();
    expect(parseMoneyToCents("1.2.3")).toBeNull();
    expect(parseMoneyToCents("abc")).toBeNull();
    expect(parseMoneyToCents("")).toBeNull();
    expect(parseMoneyToCents("-10")).toBe(-1000);
  });
  it("formats CAD", () => {
    expect(formatMoney(123456)).toBe("$1,234.56");
    expect(formatMoney(0)).toBe("$0.00");
  });
});

describe("computeTotals", () => {
  const hst = 1500;
  it("taxes included lines at 15% HST", () => {
    const t = computeTotals([
      { quantity: 1, unitPriceCents: 25000, taxRateBps: hst, included: true },
      { quantity: 2, unitPriceCents: 5000, taxRateBps: hst, included: true },
    ]);
    expect(t.subtotalCents).toBe(35000);
    expect(t.taxCents).toBe(5250);
    expect(t.totalCents).toBe(40250);
  });

  it("excludes unselected optional lines", () => {
    const t = computeTotals([
      { quantity: 1, unitPriceCents: 25000, taxRateBps: hst, included: true },
      { quantity: 1, unitPriceCents: 9900, taxRateBps: hst, included: false },
    ]);
    expect(t.subtotalCents).toBe(25000);
    expect(t.totalCents).toBe(28750);
  });

  it("applies percentage discount before tax", () => {
    const t = computeTotals([{ quantity: 1, unitPriceCents: 20000, taxRateBps: hst, included: true }], { type: "percent", bps: 1000 });
    expect(t.discountCents).toBe(2000);
    expect(t.taxCents).toBe(2700);
    expect(t.totalCents).toBe(20700);
  });

  it("allocates an amount discount across taxed and untaxed lines exactly", () => {
    const t = computeTotals(
      [
        { quantity: 1, unitPriceCents: 10000, taxRateBps: hst, included: true },
        { quantity: 1, unitPriceCents: 10000, taxRateBps: null, included: true },
      ],
      { type: "amount", cents: 3333 },
    );
    expect(t.discountCents).toBe(3333);
    // taxed base receives half (rounded by largest remainder): 10000 - 1667 = 8333 or 8334
    const base = t.taxBreakdown[0].baseCents;
    expect([8333, 8334]).toContain(base);
    expect(t.totalCents).toBe(20000 - 3333 + t.taxCents);
  });

  it("never discounts below zero", () => {
    const t = computeTotals([{ quantity: 1, unitPriceCents: 1000, taxRateBps: hst, included: true }], { type: "amount", cents: 5000 });
    expect(t.discountCents).toBe(1000);
    expect(t.totalCents).toBe(0);
  });

  it("handles fractional quantities with half-up rounding", () => {
    const t = computeTotals([{ quantity: 1.5, unitPriceCents: 333, taxRateBps: null, included: true }]);
    expect(t.lineTotals[0]).toBe(500); // 499.5 → 500
  });
});
