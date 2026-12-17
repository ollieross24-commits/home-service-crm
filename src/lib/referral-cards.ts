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
};

export type ResolvedCardSettings = { enabled: boolean; amountCents: number; perHouse: number; neededBeforeOwn: number; autoIssue: boolean };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

export function resolveCardSettings(s: ReferralCardSettings | null | undefined): ResolvedCardSettings {
  const perHouse = clamp(s?.perHouse ?? 3, 2, 10);
  return {
    enabled: s?.enabled === true,
    amountCents: clamp(s?.amountCents ?? 5000, 100, 1_000_000),
    perHouse,
    neededBeforeOwn: clamp(s?.neededBeforeOwn ?? Math.min(2, perHouse - 1), 1, perHouse - 1),
    autoIssue: s?.autoIssue !== false,
  };
}

/** What a house sees about its own set. `used` counts only cards used by other, new customers. */
export function houseProgress(cfg: { neededBeforeOwn: number }, used: number, ownUsed: boolean) {
  const left = Math.max(0, cfg.neededBeforeOwn - used);
  return { used, needed: cfg.neededBeforeOwn, left, unlocked: left === 0 && !ownUsed, ownUsed };
}
