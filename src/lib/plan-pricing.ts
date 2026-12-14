import { computeTotals, type Discount } from "@/lib/money";

/**
 * Service plan pricing. A plan has one standard price per visit (the services, less the plan discount) and the owner
 * can set a different price for any single visit, e.g. a cheaper first clean or a pricier one. Pure, so the editor
 * preview and the server share the exact same numbers.
 */
export type PlanLine = { quantity: number; unitPriceCents: number; taxRateBps: number | null };

export type PlanDiscount =
  | { type: "none" }
  | { type: "percent"; percent: number }
  | { type: "amount"; cents: number };

export type VisitPrices = Record<string, number>;

export const ADJUSTMENT_NAME = "Visit adjustment";

function calcDiscount(d: PlanDiscount): Discount {
  if (d.type === "percent" && d.percent > 0) return { type: "percent", bps: Math.round(d.percent * 100) };
  if (d.type === "amount" && d.cents > 0) return { type: "amount", cents: d.cents };
  return null;
}

export type VisitShape<L extends PlanLine> = {
  /** The lines to price: the plan's services, plus one "visit adjustment" line when this visit costs more than the list price. */
  lines: (L | (PlanLine & { adjustment: true }))[];
  /** How to discount them, in the units the job form takes: dollars for "amount", percent for "percent". */
  discount: { type: "none" | "amount" | "percent"; value: number };
  listCents: number;
  /** Price before tax. */
  priceCents: number;
  discountCents: number;
  taxCents: number;
  /** True when this visit has its own price instead of the plan's standard one. */
  custom: boolean;
};

/**
 * Works out one visit. `override` is the pre-tax price for just this visit. A cheaper visit shows the difference as a
 * discount; a pricier one adds a separate "visit adjustment" line at the plan's tax rate, because a discount can't be negative.
 */
export function shapeVisit<L extends PlanLine>(lines: L[], plan: PlanDiscount, override?: number | null): VisitShape<L> {
  const priced = (ls: PlanLine[], d: Discount) =>
    computeTotals(ls.map((l) => ({ quantity: l.quantity, unitPriceCents: l.unitPriceCents, taxRateBps: l.taxRateBps, included: true })), d);
  const list = priced(lines, null).subtotalCents;
  if (override == null || !Number.isFinite(override) || override < 0) {
    const t = priced(lines, calcDiscount(plan));
    const d = plan.type === "percent" && plan.percent > 0 ? { type: "percent" as const, value: plan.percent } : plan.type === "amount" && plan.cents > 0 ? { type: "amount" as const, value: plan.cents / 100 } : { type: "none" as const, value: 0 };
    return { lines, discount: d, listCents: list, priceCents: t.subtotalCents - t.discountCents, discountCents: t.discountCents, taxCents: t.taxCents, custom: false };
  }
  if (override <= list) {
    const cents = list - override;
    const t = priced(lines, cents > 0 ? { type: "amount", cents } : null);
    return {
      lines,
      discount: cents > 0 ? { type: "amount", value: cents / 100 } : { type: "none", value: 0 },
      listCents: list,
      priceCents: t.subtotalCents - t.discountCents,
      discountCents: t.discountCents,
      taxCents: t.taxCents,
      custom: true,
    };
  }
  const extra: PlanLine & { adjustment: true } = { quantity: 1, unitPriceCents: override - list, taxRateBps: lines[0]?.taxRateBps ?? null, adjustment: true };
  const t = priced([...lines, extra], null);
  return { lines: [...lines, extra], discount: { type: "none", value: 0 }, listCents: list, priceCents: t.subtotalCents, discountCents: 0, taxCents: t.taxCents, custom: true };
}

/** The price override for visit `n` (1-based), if the owner set one. */
export function overrideFor(prices: VisitPrices | null | undefined, n: number): number | null {
  const v = prices?.[String(n)];
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

/** Totals for the whole term: every visit's price (with its own override), and what the standard price would have been. */
export function termPricing<L extends PlanLine>(lines: L[], plan: PlanDiscount, prices: VisitPrices | null | undefined, visits: number) {
  const standard = shapeVisit(lines, plan, null);
  let contract = 0;
  const each: VisitShape<L>[] = [];
  for (let n = 1; n <= visits; n++) {
    const s = shapeVisit(lines, plan, overrideFor(prices, n));
    each.push(s);
    contract += s.priceCents;
  }
  return { standard, each, contractCents: contract, listTotalCents: standard.listCents * visits };
}

/** Drops prices for visits that no longer exist and prices equal to the standard one. */
export function cleanVisitPrices(prices: VisitPrices | null | undefined, visits: number, standardCents: number): VisitPrices {
  const out: VisitPrices = {};
  for (const [k, v] of Object.entries(prices ?? {})) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 1 && n <= visits && Number.isFinite(v) && v >= 0 && Math.round(v) !== standardCents) out[String(n)] = Math.round(v);
  }
  return out;
}
