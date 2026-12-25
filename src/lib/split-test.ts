export type Side = "a" | "b";
export type Tally = { views: number; sent: number };

export const rateOf = (t: Tally) => (t.views ? Math.min(1, t.sent / t.views) : 0);
/** Visits each version needs before a difference means anything. */
export const ENOUGH_VIEWS = 100;
const ENOUGH_SENT = 10;

/**
 * Whether one version really does better, or it could still be luck. Two proportions compared at 95%.
 * early = too few visits to say.
 */
export function verdict(a: Tally, b: Tally): "early" | "even" | Side {
  if (Math.min(a.views, b.views) < ENOUGH_VIEWS || a.sent + b.sent < ENOUGH_SENT) return "early";
  const [x, y] = [rateOf(a), rateOf(b)];
  const both = Math.min(1, (a.sent + b.sent) / (a.views + b.views));
  const spread = Math.sqrt(both * (1 - both) * (1 / a.views + 1 / b.views));
  if (!spread || Math.abs(x - y) / spread < 1.96) return "even";
  return x > y ? "a" : "b";
}
