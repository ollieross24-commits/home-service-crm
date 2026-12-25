import { formatInTz } from "./dates";
import { computeTotals, formatMoney } from "./money";
import { optionsProblem, type Choice, type Option } from "./shop-options";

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
/** The only places a buyer can be sent back to: the shop, landing pages, booking pages and a request to pay. */
export const BACK = /^\/((shop|l|b)\/[a-z0-9-]{1,80}(\/[a-z0-9-]{1,80})?|p\/pay\/[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{32})$/;
/** How long somebody has to pay before what they picked is up for sale again. Stripe's shortest is 30 minutes. */
export const HOLD_MINUTES = 35;

export type Every = "month" | "year";
export const MAX_PAYMENTS = 60;
export type Repeat = { every: Every | null; payments: number | null };

export type OrderLine = { productId: string; /** Which size or color, when it comes in more than one. The name says it in words. */ choice?: string; name: string; unitCents: number; quantity: number; taxBps: number | null; /** Paying for a meeting: the time they picked, and what was said about canceling. */ meeting?: { at: string; terms: string | null }; /** Charged again every month or year, for good or for a number of payments. */ every?: Every; payments?: number | null };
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

/** What's charged each time after today: the line that repeats, with its tax. A code only counts for the first payment. */
export function laterSum(lines: OrderLine[]): (OrderSum & { line: OrderLine; every: Every; payments: number | null }) | null {
  const line = lines.find((l) => l.every);
  return line ? { ...orderSum([line], null, 0), line, every: line.every!, payments: line.payments ?? null } : null;
}
/** Follows a price: "$49.00 every month", "$49.00 a month, 6 payments". */
export const repeatWords = (r: Repeat) => (!r.every ? "" : r.payments ? `a ${r.every}, ${r.payments} payments` : `every ${r.every}`);
/** What the order form says will happen after today. */
export function laterWords(l: { totalCents: number; every: Every; payments: number | null }, currency: string): string {
  const each = formatMoney(l.totalCents, currency);
  if (!l.payments) return `Then ${each} every ${l.every} until you stop. You can stop any time from your order page.`;
  const left = l.payments - 1;
  return left === 1 ? `Then one more payment of ${each} in a ${l.every}.` : `Then ${left} more payments of ${each}, one a ${l.every}.`;
}

/** What stops a product from being sold, in plain words, or null. */
export function productProblem(p: { name: string; priceCents: number; summary: string | null; body: string; every?: string | null; ships?: boolean; options?: Option[]; choices?: Pick<Choice, "id" | "values" | "on">[] }): string | null {
  if (!p.name.trim()) return "Name it";
  const kinds = p.options?.length ? optionsProblem(p.options, p.choices ?? []) : null;
  if (kinds) return kinds;
  if (p.priceCents < MIN_CHARGE) return "The price has to be at least $0.50";
  if (p.every && p.ships) return "Something you send can't be paid every month or year. Untick one of the two";
  if (!p.summary?.trim() && !p.body.trim()) return "Say what they get";
  return null;
}

/** Under a payment somebody was asked for: when it was asked, looked at or paid. */
export function requestWhen(r: { status: string; createdAt: Date; openedAt: Date | null; order: { number: number; paidAt: string } | null }, timezone: string): string {
  const day = (d: Date | string) => formatInTz(new Date(d), timezone, "MMM d");
  if (r.order) return `Paid ${day(r.order.paidAt)}, order ${r.order.number}`;
  const asked = `Asked ${day(r.createdAt)}`;
  return r.status === "canceled" ? asked : r.openedAt ? `${asked}, opened ${day(r.openedAt)}` : `${asked}, not opened yet`;
}

export const ORDER_STATES = { pending: "Paying", paid: "Paid", left: "Didn't finish" } as const;
export type OrderState = keyof typeof ORDER_STATES;

/** What sits in the visitor's own browser until they pay. */
export type CartItem = { id: string; /** Which size or color, when it comes in more than one. */ choice?: string; quantity: number; /** Paid every month or year. There can be one of those in an order. */ repeats?: true };
export function readCart(raw: string | null): CartItem[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.flatMap((x: { id?: unknown; choice?: unknown; quantity?: unknown; repeats?: unknown }) => (typeof x?.id === "string" && Number.isInteger(x.quantity) && Number(x.quantity) > 0 ? [{ id: x.id, ...(typeof x.choice === "string" ? { choice: x.choice.slice(0, 20) } : {}), quantity: x.repeats === true ? 1 : Math.min(MAX_EACH, Number(x.quantity)), ...(x.repeats === true ? { repeats: true as const } : {}) }] : [])).slice(0, MAX_LINES);
  } catch {
    return [];
  }
}
