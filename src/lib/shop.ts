import { computeTotals, formatMoney } from "./money";

/**
 * The shop: what an order comes to, in one place. The order form, the server and the invoice all use this, so the price
 * somebody sees is the price their card is charged. The server always looks the prices up again.
 */
export const MAX_LINES = 20;
export const MAX_EACH = 99;
/** Stripe doesn't take less than this. */
export const MIN_CHARGE = 50;
/** Nor more than this. */
export const MAX_CHARGE = 99_999_999;
export const MAX_PRICE = 5_000_000;
/** The only places a buyer can be sent back to: the shop, landing pages and booking pages. */
export const BACK = /^\/(shop|l|b)\/[a-z0-9-]{1,80}(\/[a-z0-9-]{1,80})?$/;
/** How long somebody has to pay before what they picked is up for sale again. Stripe's shortest is 30 minutes. */
export const HOLD_MINUTES = 35;

export type OrderLine = { productId: string; name: string; unitCents: number; quantity: number; taxBps: number | null; /** Paying for a meeting: the time they picked, and what was said about canceling. */ meeting?: { at: string; terms: string | null } };
export type Coupon = { code: string; percent: number | null; amountCents: number | null; productId: string | null };
/** Percent or money off. Only off what it's for, and never off the shipping. */
export function couponOff(lines: OrderLine[], c: Coupon | null): number {
  if (!c) return 0;
  const base = lines.filter((l) => !c.productId || l.productId === c.productId).reduce((n, l) => n + l.unitCents * l.quantity, 0);
  return Math.min(base, c.percent !== null ? Math.round((base * c.percent) / 100) : c.amountCents ?? 0);
}
export const couponWords = (c: Pick<Coupon, "percent" | "amountCents">, currency: string) => (c.percent !== null ? `${c.percent}% off` : `${formatMoney(c.amountCents, currency)} off`);
export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24);

export type OrderSum = { itemsCents: number; discountCents: number; shippingCents: number; taxCents: number; totalCents: number };
export function orderSum(lines: OrderLine[], coupon: Coupon | null, shippingCents: number): OrderSum {
  const discountCents = couponOff(lines, coupon);
  const t = computeTotals(
    withShipping(lines, shippingCents).map((l) => ({ quantity: l.quantity, unitPriceCents: l.unitCents, taxRateBps: l.taxBps, included: true })),
    discountCents ? { type: "amount", cents: discountCents } : null,
  );
  return { itemsCents: t.subtotalCents - shippingCents, discountCents, shippingCents, taxCents: t.taxCents, totalCents: t.totalCents };
}
/** Shipping is a line of its own on the invoice, taxed the same way as what's in the box. */
export const withShipping = (lines: OrderLine[], shippingCents: number): Omit<OrderLine, "productId">[] => (shippingCents > 0 ? [...lines, { name: "Shipping", unitCents: shippingCents, quantity: 1, taxBps: lines.find((l) => l.taxBps)?.taxBps ?? null }] : lines);

/** What stops a product from being sold, in plain words, or null. */
export function productProblem(p: { name: string; priceCents: number; summary: string | null; body: string }): string | null {
  if (!p.name.trim()) return "Name it";
  if (p.priceCents < MIN_CHARGE) return "The price has to be at least $0.50";
  if (!p.summary?.trim() && !p.body.trim()) return "Say what they get";
  return null;
}

export const ORDER_STATES = { pending: "Paying", paid: "Paid", left: "Didn't finish" } as const;
export type OrderState = keyof typeof ORDER_STATES;

/** What sits in the visitor's own browser until they pay. */
export type CartItem = { id: string; quantity: number };
export function readCart(raw: string | null): CartItem[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.flatMap((x: { id?: unknown; quantity?: unknown }) => (typeof x?.id === "string" && Number.isInteger(x.quantity) && Number(x.quantity) > 0 ? [{ id: x.id, quantity: Math.min(MAX_EACH, Number(x.quantity)) }] : [])).slice(0, MAX_LINES);
  } catch {
    return [];
  }
}
