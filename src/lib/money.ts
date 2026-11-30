// All money is integer cents. Never use floats for stored amounts.

export function formatMoney(cents: number | null | undefined, currency = "CAD", opts: { compact?: boolean; showCents?: boolean } = {}): string {
  const v = (cents ?? 0) / 100;
  const showCents = opts.showCents ?? true;
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    notation: opts.compact ? "compact" : "standard",
    minimumFractionDigits: opts.compact ? 0 : showCents ? 2 : 0,
    maximumFractionDigits: opts.compact ? 1 : showCents ? 2 : 0,
  }).format(v);
}

/** "1,234.5" / "$1234.50" → 123450. Returns null when not a valid amount. */
export function parseMoneyToCents(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^-?\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === "" || cleaned === "-") return null;
  const [whole, frac = ""] = cleaned.split(".");
  const sign = whole.startsWith("-") ? -1 : 1;
  const w = Math.abs(parseInt(whole || "0", 10));
  return sign * (w * 100 + parseInt((frac + "00").slice(0, 2), 10));
}

export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

/** Round half away from zero. */
export function roundHalfUp(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n));
}

export type PricedLine = {
  quantity: number;
  unitPriceCents: number;
  /** Tax rate in basis points (1500 = 15%). null/0 = not taxed. */
  taxRateBps: number | null;
  /** Optional lines the customer hasn't selected are excluded. */
  included: boolean;
};

export type Discount = { type: "amount"; cents: number } | { type: "percent"; bps: number } | null;

export type Totals = {
  lineTotals: number[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  taxBreakdown: { rateBps: number; baseCents: number; taxCents: number }[];
  totalCents: number;
};

/**
 * Computes totals. Discount is applied before tax and allocated across included lines in proportion
 * to their amounts so each tax group is taxed on its discounted base. Tax is rounded once per rate.
 */
export function computeTotals(lines: PricedLine[], discount: Discount = null): Totals {
  const lineTotals = lines.map((l) => roundHalfUp(l.quantity * l.unitPriceCents));
  const subtotal = lines.reduce((s, l, i) => (l.included ? s + lineTotals[i] : s), 0);
  let discountCents = 0;
  if (discount && subtotal > 0) {
    discountCents = discount.type === "amount" ? discount.cents : roundHalfUp((subtotal * discount.bps) / 10000);
    discountCents = Math.max(0, Math.min(discountCents, subtotal));
  }
  // allocate discount proportionally (largest remainder so it sums exactly)
  const included = lines.map((l, i) => ({ i, amt: l.included ? lineTotals[i] : 0 }));
  const alloc = new Array(lines.length).fill(0);
  if (discountCents > 0 && subtotal > 0) {
    let assigned = 0;
    const parts = included.map(({ i, amt }) => {
      const exact = (amt * discountCents) / subtotal;
      const floor = Math.floor(exact);
      assigned += floor;
      return { i, floor, rem: exact - floor };
    });
    let left = discountCents - assigned;
    parts.sort((a, b) => b.rem - a.rem);
    for (const p of parts) {
      alloc[p.i] = p.floor + (left > 0 ? 1 : 0);
      if (left > 0) left--;
    }
  }
  const groups = new Map<number, number>();
  lines.forEach((l, i) => {
    if (!l.included || !l.taxRateBps) return;
    groups.set(l.taxRateBps, (groups.get(l.taxRateBps) ?? 0) + lineTotals[i] - alloc[i]);
  });
  const taxBreakdown = [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rateBps, baseCents]) => ({ rateBps, baseCents, taxCents: roundHalfUp((baseCents * rateBps) / 10000) }));
  const taxCents = taxBreakdown.reduce((s, g) => s + g.taxCents, 0);
  return { lineTotals, subtotalCents: subtotal, discountCents, taxCents, taxBreakdown, totalCents: subtotal - discountCents + taxCents };
}
