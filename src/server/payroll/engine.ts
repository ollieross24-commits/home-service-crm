/**
 * Canadian payroll deductions, CRA T4127 "Option 1" structure (annualized pay-period method).
 * Every rate, threshold and maximum comes from a rule set entered from the official guide — nothing is hard-coded here.
 * Amounts are in cents. Rates are decimals (0.0595 = 5.95%).
 *
 * Not covered (yet): RRSP/RPP/union-dues deductions (F, F2, U1), prescribed-zone deductions (HD), authorized
 * deductions (F1), labour-sponsored funds, Quebec. See docs/PAYROLL.md.
 */

export type Bracket = { threshold: number; rate: number; constant: number };

export type FederalRules = {
  brackets: Bracket[];
  /** Basic personal amount: max below `reduceFrom`, min above `reduceTo`, linear in between. */
  bpa: { max: number; min: number; reduceFrom: number; reduceTo: number };
  canadaEmploymentAmount: number;
  lowestRate: number;
};

export type ProvincialRules = {
  brackets: Bracket[];
  bpa: number;
  lowestRate: number;
  /** Optional provincial low-income tax reduction: amount − (A − threshold) × rate, not below 0. */
  reduction?: { amount: number; threshold: number; rate: number } | null;
  /** Vacation pay in basis points by completed years of service, ascending. */
  vacation: { afterYears: number; bps: number }[];
};

export type CppRules = { ympe: number; yampe: number; basicExemption: number; rate: number; baseRate: number; firstAdditionalRate: number; cpp2Rate: number; maxContribution: number; maxCpp2: number };
export type EiRules = { maxInsurable: number; rate: number; maxPremium: number; employerMultiplier: number };

export type RuleSet = { federal: FederalRules; cpp: CppRules; ei: EiRules; provincial: ProvincialRules };

export type DeductionInput = {
  periodsPerYear: number;
  /** Gross pay this period that is taxable, pensionable and insurable (vacation pay included). */
  grossCents: number;
  ytd: { pensionableCents: number; cppCents: number; cpp2Cents: number; insurableCents: number; eiCents: number };
  td1FederalCents: number | null;
  td1ProvincialCents: number | null;
  cppExempt?: boolean;
  eiExempt?: boolean;
  additionalTaxCents?: number;
};

export type DeductionResult = {
  cppCents: number;
  cpp2Cents: number;
  eiCents: number;
  federalTaxCents: number;
  provincialTaxCents: number;
  employerCppCents: number;
  employerCpp2Cents: number;
  employerEiCents: number;
  netCents: number;
  /** Intermediate values, stored on the pay stub so the calculation can be audited. */
  trace: Record<string, number>;
};

const r2 = (n: number) => Math.round(n);
const pos = (n: number) => (n > 0 ? n : 0);

function bracketFor(brackets: Bracket[], a: number) {
  let b = brackets[0];
  for (const x of brackets) if (a >= x.threshold) b = x;
  return b;
}

export function federalBpa(f: FederalRules, annualIncome: number) {
  const { max, min, reduceFrom, reduceTo } = f.bpa;
  if (annualIncome <= reduceFrom) return max;
  if (annualIncome >= reduceTo) return min;
  return max - ((annualIncome - reduceFrom) * (max - min)) / (reduceTo - reduceFrom);
}

export function vacationBps(p: ProvincialRules, yearsOfService: number) {
  let bps = 0;
  for (const v of p.vacation) if (yearsOfService >= v.afterYears) bps = v.bps;
  return bps;
}

export function calculateDeductions(input: DeductionInput, rules: RuleSet): DeductionResult {
  const P = input.periodsPerYear;
  const I = input.grossCents;
  const { cpp, ei, federal, provincial } = rules;

  // CPP (base + first additional)
  let C = 0;
  if (!input.cppExempt) {
    const room = pos(cpp.maxContribution - input.ytd.cppCents);
    C = Math.min(room, pos(r2(cpp.rate * (I - cpp.basicExemption / P))));
  }
  // CPP2 (second additional) on pensionable earnings between YMPE and YAMPE
  let C2 = 0;
  if (!input.cppExempt) {
    const before = input.ytd.pensionableCents;
    const after = before + I;
    const portion = pos(Math.min(after, cpp.yampe) - Math.max(before, cpp.ympe));
    C2 = Math.min(pos(cpp.maxCpp2 - input.ytd.cpp2Cents), r2(portion * cpp.cpp2Rate));
  }
  // EI
  let EI = 0;
  if (!input.eiExempt) {
    const insurable = Math.min(I, pos(ei.maxInsurable - input.ytd.insurableCents));
    EI = Math.min(pos(ei.maxPremium - input.ytd.eiCents), r2(insurable * ei.rate));
  }

  // Enhanced CPP contributions are deducted from income (F5A); base contributions give a credit (K2).
  const F5A = C * (cpp.firstAdditionalRate / cpp.rate) + C2;
  const A = pos(P * (I - F5A));

  const fb = bracketFor(federal.brackets, A);
  const TC = input.td1FederalCents ?? federalBpa(federal, A);
  const K1 = federal.lowestRate * TC;
  const baseCppAnnual = Math.min(P * C * (cpp.baseRate / cpp.rate), cpp.maxContribution * (cpp.baseRate / cpp.rate));
  const eiAnnual = Math.min(P * EI, ei.maxPremium);
  const K2 = federal.lowestRate * (baseCppAnnual + eiAnnual);
  const K4 = federal.lowestRate * Math.min(A, federal.canadaEmploymentAmount);
  const T3 = pos(fb.rate * A - fb.constant - K1 - K2 - K4);
  const T1 = T3;

  const pb = bracketFor(provincial.brackets, A);
  const TCP = input.td1ProvincialCents ?? provincial.bpa;
  const K1P = provincial.lowestRate * TCP;
  const K2P = provincial.lowestRate * (baseCppAnnual + eiAnnual);
  const T4 = pos(pb.rate * A - pb.constant - K1P - K2P);
  const S = provincial.reduction ? pos(provincial.reduction.amount - pos(A - provincial.reduction.threshold) * provincial.reduction.rate) : 0;
  const T2 = pos(T4 - S);

  const fedTax = r2(T1 / P) + (input.additionalTaxCents ?? 0);
  const provTax = r2(T2 / P);
  return {
    cppCents: C,
    cpp2Cents: C2,
    eiCents: EI,
    federalTaxCents: fedTax,
    provincialTaxCents: provTax,
    employerCppCents: C,
    employerCpp2Cents: C2,
    employerEiCents: r2(EI * ei.employerMultiplier),
    netCents: I - C - C2 - EI - fedTax - provTax,
    trace: { P, I, C, C2, EI, F5A: r2(F5A), A: r2(A), TC: r2(TC), K1: r2(K1), K2: r2(K2), K4: r2(K4), T3: r2(T3), TCP: r2(TCP), K1P: r2(K1P), K2P: r2(K2P), T4: r2(T4), S: r2(S), T2: r2(T2) },
  };
}

/** Throws with a readable message if a rule set is missing anything the engine needs. */
export function assertRuleSet(r: unknown): asserts r is RuleSet {
  const x = r as RuleSet;
  const need = (cond: unknown, what: string) => {
    if (!cond) throw new Error(`Payroll rule set is missing ${what}`);
  };
  need(x?.federal?.brackets?.length, "federal tax brackets");
  need(x.federal.bpa && x.federal.canadaEmploymentAmount && x.federal.lowestRate, "federal basic personal amount, Canada employment amount or lowest rate");
  need(x?.provincial?.brackets?.length && x.provincial.bpa && x.provincial.lowestRate, "provincial brackets, basic personal amount or lowest rate");
  need(x.provincial.vacation?.length, "provincial vacation pay rules");
  need(x?.cpp?.ympe && x.cpp.yampe && x.cpp.rate && x.cpp.maxContribution && x.cpp.cpp2Rate, "CPP parameters");
  need(x?.ei?.maxInsurable && x.ei.rate && x.ei.maxPremium && x.ei.employerMultiplier, "EI parameters");
}
