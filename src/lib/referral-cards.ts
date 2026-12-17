/** Referral cards: settings with defaults, and the pure rules about when a house may use its own card. */
export type ReferralCardSettings = {
  enabled?: boolean;
  /** Worth of each card, in cents. */
  amountCents?: number;
  /** How many cards each house is given. */
  perHouse?: number;
  /** How many of a house's cards new customers must use before the house may use one itself. */
  neededBeforeOwn?: number;
  /** Give a house its cards by itself once its first bill is paid. */
  autoIssue?: boolean;
  /** Extra lines the business adds to the card terms (an expiry, a service area). Plain text. */
  extraTerms?: string;
};

export type ResolvedCardSettings = { enabled: boolean; amountCents: number; perHouse: number; neededBeforeOwn: number; autoIssue: boolean; extraTerms: string };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

export function resolveCardSettings(s: ReferralCardSettings | null | undefined): ResolvedCardSettings {
  const perHouse = clamp(s?.perHouse ?? 3, 2, 10);
  return {
    enabled: s?.enabled === true,
    amountCents: clamp(s?.amountCents ?? 5000, 100, 1_000_000),
    perHouse,
    neededBeforeOwn: clamp(s?.neededBeforeOwn ?? Math.min(2, perHouse - 1), 1, perHouse - 1),
    autoIssue: s?.autoIssue !== false,
    extraTerms: (s?.extraTerms ?? "").trim().slice(0, 1000),
  };
}

/**
 * What a house sees about its own set. `used` counts only cards used by other, new customers whose bill is paid (see cardCounts).
 * `pending` is cards a new customer has used but whose bill isn't paid yet.
 */
export function houseProgress(cfg: { neededBeforeOwn: number }, used: number, ownUsed: boolean, pending = 0) {
  const left = Math.max(0, cfg.neededBeforeOwn - used);
  return { used, needed: cfg.neededBeforeOwn, left, unlocked: left === 0 && !ownUsed, ownUsed, pending };
}

/**
 * Whether a card used by a new customer counts toward unlocking the house's own card. Only a bill that is paid in full and
 * stays paid (refunds taken off) counts, and some of it must be real money rather than just the card itself.
 */
export function cardCounts(inv: { status: string; totalCents: number; amountPaidCents: number; amountRefundedCents: number }, cardAppliedCents: number): boolean {
  if (inv.status !== "paid") return false;
  if (inv.amountPaidCents - inv.amountRefundedCents < inv.totalCents) return false;
  return inv.totalCents - cardAppliedCents > 0;
}

/** Text colour that stays readable on a business's brand colour: white on dark colours, near-black on light ones. */
export function inkOn(hex: string): "#ffffff" | "#16191d" {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.35 ? "#16191d" : "#ffffff";
}
