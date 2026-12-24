import { formatMoney } from "./money";

/** What an affiliate earns. Copied onto each person they bring in, so a later change never touches an old promise. */
export type AffiliateTerms = {
  kind: "percent" | "fixed";
  /** Of what the client pays before tax. Used when kind is percent. */
  percent: number;
  /** For each payment. Used when kind is fixed. */
  cents: number;
  /** How many of the client's payments count. Null: every one, for as long as they stay. */
  payments: number | null;
};

export const DEFAULT_TERMS: AffiliateTerms = { kind: "percent", percent: 20, cents: 10000, payments: 12 };

const cad = (c: number) => formatMoney(c, "CAD", { showCents: c % 100 > 0 });

/** "20% of their first 12 payments" */
export function termsText(t: AffiliateTerms) {
  if (t.kind === "percent") return t.payments === null ? `${t.percent}% of every payment, for as long as they stay` : t.payments === 1 ? `${t.percent}% of their first payment` : `${t.percent}% of their first ${t.payments} payments`;
  return t.payments === null ? `${cad(t.cents)} for every payment, for as long as they stay` : t.payments === 1 ? `${cad(t.cents)} when they first pay` : `${cad(t.cents)} for each of their first ${t.payments} payments`;
}

/**
 * What one payment earns. `nth` is which of the client's payments this is, from 1. A fixed amount never comes to more
 * than the client paid.
 */
export function commissionOn(t: AffiliateTerms, paidCents: number, nth: number) {
  if (paidCents <= 0 || (t.payments !== null && nth > t.payments)) return 0;
  return t.kind === "percent" ? Math.floor((paidCents * t.percent) / 100) : Math.min(t.cents, paidCents);
}

/** What's left of a commission once part of the payment went back to the client. */
export const afterRefund = (cents: number, paidCents: number, refundedCents: number) => (paidCents <= 0 ? 0 : Math.max(0, Math.floor((cents * Math.max(0, paidCents - refundedCents)) / paidCents)));

export type AffiliateStatus = "pending" | "active" | "paused" | "declined";
export const AFFILIATE_STATUS: Record<AffiliateStatus, { label: string; tone: "neutral" | "primary" | "success" | "warning" }> = {
  pending: { label: "Wants to join", tone: "warning" },
  active: { label: "Active", tone: "success" },
  paused: { label: "Paused", tone: "neutral" },
  declined: { label: "Turned down", tone: "neutral" },
};

/** Remembers whose link someone came from. Set by /a/{code}, read when they book, fill in a form or sign up. */
export const AFFILIATE_COOKIE = "squall_via";
export const CODE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

/** Pages an affiliate's link can lead to. The first letter keeps the link short. */
export type AffiliateTarget = { kind: "plan" | "page" | "booking"; id: string };
export const TARGET_PATH = { plan: "join", page: "l", booking: "b" } as const;
