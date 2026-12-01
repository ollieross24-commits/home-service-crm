import { describe, expect, it } from "vitest";
import { calculateDeductions, federalBpa, vacationBps, type RuleSet } from "@/server/payroll/engine";

// MADE-UP TEST PARAMETERS — round numbers chosen so results can be checked by hand. NOT real CRA values.
const TEST: RuleSet = {
  federal: {
    brackets: [
      { threshold: 0, rate: 0.1, constant: 0 },
      { threshold: 5_000_000, rate: 0.2, constant: 500_000 },
    ],
    bpa: { max: 1_000_000, min: 800_000, reduceFrom: 10_000_000, reduceTo: 20_000_000 },
    canadaEmploymentAmount: 100_000,
    lowestRate: 0.1,
  },
  provincial: {
    brackets: [
      { threshold: 0, rate: 0.05, constant: 0 },
      { threshold: 5_000_000, rate: 0.1, constant: 250_000 },
    ],
    bpa: 1_000_000,
    lowestRate: 0.05,
    reduction: { amount: 20_000, threshold: 2_000_000, rate: 0.05 },
    vacation: [
      { afterYears: 0, bps: 400 },
      { afterYears: 8, bps: 600 },
    ],
  },
  cpp: { ympe: 6_000_000, yampe: 7_000_000, basicExemption: 350_000, rate: 0.06, baseRate: 0.05, firstAdditionalRate: 0.01, cpp2Rate: 0.04, maxContribution: 339_000, maxCpp2: 40_000 },
  ei: { maxInsurable: 6_000_000, rate: 0.02, maxPremium: 120_000, employerMultiplier: 1.4 },
};
const ytd0 = { pensionableCents: 0, cppCents: 0, cpp2Cents: 0, insurableCents: 0, eiCents: 0 };

describe("payroll engine (structure check with made-up parameters)", () => {
  it("weekly $1,000: CPP, EI and taxes match a hand calculation", () => {
    const r = calculateDeductions({ periodsPerYear: 52, grossCents: 100_000, ytd: ytd0, td1FederalCents: null, td1ProvincialCents: null }, TEST);
    // CPP = 6% × (100000 − 350000/52) = 6% × 93269.23 = 5596
    expect(r.cppCents).toBe(5596);
    expect(r.cpp2Cents).toBe(0);
    expect(r.eiCents).toBe(2000);
    // F5A = 5596 × (0.01/0.06) = 932.67; A = 52 × (100000 − 932.67) = 5,151,501 → 2nd bracket
    expect(r.trace.A).toBe(5151501);
    // K1 = 0.1 × 1,000,000; K2 = 0.1 × (52×5596×5/6 + 52×2000) = 0.1 × (242493.33 + 104000) = 34649.33; K4 = 0.1 × 100000
    expect(r.trace.K2).toBe(34649);
    // T3 = 0.2×5151501 − 500000 − 100000 − 34649.33 − 10000 = 385650.87 → /52 = 7416.36 → 7416
    expect(r.federalTaxCents).toBe(7416);
    // T4 = 0.1×5151501 − 250000 − 50000 − 0.05×346493.33 = 197825.43; S = 20000 − (3151501×0.05) < 0 → 0; /52 = 3804.34
    expect(r.provincialTaxCents).toBe(3804);
    expect(r.netCents).toBe(100_000 - 5596 - 2000 - 7416 - 3804);
    expect(r.employerEiCents).toBe(2800);
  });

  it("stops CPP and EI at the yearly maximums", () => {
    const ytd = { pensionableCents: 5_800_000, cppCents: 338_000, cpp2Cents: 0, insurableCents: 5_950_000, eiCents: 119_000 };
    const r = calculateDeductions({ periodsPerYear: 26, grossCents: 300_000, ytd, td1FederalCents: null, td1ProvincialCents: null }, TEST);
    expect(r.cppCents).toBe(1000);
    expect(r.eiCents).toBe(1000); // only 50,000 insurable left × 2%
    // CPP2 on earnings between 60,000 and 61,000 = 100,000 × 4%
    expect(r.cpp2Cents).toBe(4000);
  });

  it("CPP2 is capped and only applies above the first ceiling", () => {
    const ytd = { pensionableCents: 6_950_000, cppCents: 339_000, cpp2Cents: 38_000, insurableCents: 6_000_000, eiCents: 120_000 };
    const r = calculateDeductions({ periodsPerYear: 12, grossCents: 500_000, ytd, td1FederalCents: null, td1ProvincialCents: null }, TEST);
    expect(r.cppCents).toBe(0);
    expect(r.cpp2Cents).toBe(2000);
    expect(r.eiCents).toBe(0);
  });

  it("low earners pay no income tax; exemptions are respected", () => {
    const r = calculateDeductions({ periodsPerYear: 52, grossCents: 10_000, ytd: ytd0, td1FederalCents: null, td1ProvincialCents: null, cppExempt: true, eiExempt: true }, TEST);
    expect(r.federalTaxCents).toBe(0);
    expect(r.provincialTaxCents).toBe(0);
    expect(r.cppCents + r.eiCents).toBe(0);
    expect(r.netCents).toBe(10_000);
  });

  it("basic personal amount phases down and vacation pay steps up with service", () => {
    expect(federalBpa(TEST.federal, 15_000_000)).toBe(900_000);
    expect(vacationBps(TEST.provincial, 2)).toBe(400);
    expect(vacationBps(TEST.provincial, 9)).toBe(600);
  });
});
