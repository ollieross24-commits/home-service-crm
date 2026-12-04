/**
 * A one-year revenue forecast built from the business's own monthly revenue. Plain arithmetic, no AI:
 *
 * 1. Growth: a straight-line fit through the logarithm of recent months gives a steady monthly growth rate.
 *    With two years of history, each calendar month's usual high or low (the season) is taken out
 *    first and put back at the end, so a slow winter doesn't read as the business shrinking.
 * 2. Barriers: service businesses tend to stall at the same few monthly revenue levels, where one more
 *    person or one more truck is needed to grow (the owner can only do so many jobs, then a crew, then an
 *    office). Approaching a barrier, growth slows to a crawl. Breaking through it, growth jumps for a few
 *    months as the new capacity fills, then settles back to the business's usual rate.
 * 3. Range: how far real months strayed from the fit sets a low and a high line that widen further out.
 *
 * Amounts are cents per month.
 */

export const FORECAST_MIN_MONTHS = 3;

export type Barrier = { cents: number; label: string };

/** Monthly revenue levels where service businesses commonly plateau, and what usually gets them past it. */
export const BARRIERS: Barrier[] = [
  { cents: 1_000_000, label: "Owner doing the work: past this you need a helper" },
  { cents: 2_500_000, label: "First full crew" },
  { cents: 5_000_000, label: "Second crew and someone booking jobs" },
  { cents: 8_500_000, label: "About $1M a year: office staff and systems" },
  { cents: 16_500_000, label: "About $2M a year: managers running crews" },
  { cents: 42_000_000, label: "About $5M a year: a second location" },
];

/** How much growth slows just under a barrier, how close counts as "just under", and the jump after it. */
const DRAG = 0.3;
const NEAR = 0.82;
const BOOST = 2.2;
const BOOST_MONTHS = 4;

export type ForecastMonth = { key: string; expected: number; low: number; high: number; closed?: boolean; changes?: string[] };

/** What the owner knows is coming: months they close for weather, and changes like hiring that lift revenue. */
export type PlannedChange = { id: string; month: string; kind: ChangeKind; label: string; /** Lift to monthly revenue once it's settled in, as a fraction (0.4 = +40%). */ effect: number };
export type ChangeKind = "tech" | "rep" | "truck" | "price" | "other";
export type ForecastPlan = { closedMonths?: number[]; changes?: PlannedChange[] };

/** Usual lift from each kind of change, as a starting point the owner can adjust. */
export const CHANGE_KINDS: { kind: ChangeKind; name: string; effect: number }[] = [
  { kind: "tech", name: "Hire a technician", effect: 0.4 },
  { kind: "rep", name: "Hire a sales rep", effect: 0.2 },
  { kind: "truck", name: "New truck or equipment", effect: 0.1 },
  { kind: "price", name: "Raise prices", effect: 0.05 },
  { kind: "other", name: "Something else", effect: 0.1 },
];

/** A new hire takes a month to get going: half the lift in their first month, all of it after. */
export function planLift(changes: PlannedChange[], key: string) {
  let m = 1;
  for (const c of changes) {
    if (c.month > key) continue;
    m *= 1 + (c.month === key ? c.effect / 2 : c.effect);
  }
  return Math.max(0, m);
}
export type BarrierState = Barrier & { status: "broken" | "next" | "later"; brokenIn: string | null; expectedIn: string | null };
export type Forecast =
  | { status: "locked"; monthsHave: number; monthsNeed: number }
  | {
      status: "ready";
      /** Average monthly growth the business has shown, as a fraction (0.04 = 4% a month). */
      growth: number;
      seasonal: boolean;
      months: ForecastMonth[];
      total: { expected: number; low: number; high: number };
      /** The last twelve months of real revenue, for comparison. */
      lastYear: number;
      barriers: BarrierState[];
    };

const addMonth = (key: string, n: number) => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** Least-squares line through (i, y[i]). */
function fit(y: number[]) {
  const n = y.length;
  const mx = (n - 1) / 2;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (i - mx) * (y[i] - my);
    sxx += (i - mx) ** 2;
  }
  const slope = sxx ? sxy / sxx : 0;
  const at = (i: number) => my + slope * (i - mx);
  const resid = Math.sqrt(y.reduce((a, v, i) => a + (v - at(i)) ** 2, 0) / Math.max(1, n - 2));
  return { slope, at, resid };
}

/**
 * `history` is full months only, oldest first, each `{ key: "YYYY-MM", cents }`, ending with last month.
 * Leading months before the first sale are ignored.
 */
export function forecastRevenue(history: { key: string; cents: number }[], horizon = 12, plan: ForecastPlan = {}): Forecast {
  const closed = new Set(plan.closedMonths ?? []);
  const isClosed = (key: string) => closed.has(Number(key.slice(5, 7)));
  const changes = (plan.changes ?? []).filter((c) => /^\d{4}-\d{2}$/.test(c.month) && Number.isFinite(c.effect));
  const first = history.findIndex((h) => h.cents > 0);
  const hist = first < 0 ? [] : history.slice(first);
  // Needs three months that actually had sales, not one job and a few empty months.
  const withSales = hist.filter((h) => h.cents > 0).length;
  if (hist.length < FORECAST_MIN_MONTHS || withSales < FORECAST_MIN_MONTHS) return { status: "locked", monthsHave: Math.min(hist.length, withSales), monthsNeed: FORECAST_MIN_MONTHS };

  // Season: each calendar month against the year around it, pulled toward "normal" so one odd year doesn't dominate.
  // Two full years before trusting a season: with one, a growth year and a busy summer look the same.
  const seasonal = hist.length >= 24;
  const season = new Map<number, number>();
  if (seasonal) {
    const ratios = new Map<number, number[]>();
    for (let i = 0; i < hist.length; i++) {
      const win = hist.slice(Math.max(0, i - 6), Math.min(hist.length, i + 6));
      const avg = win.reduce((a, b) => a + b.cents, 0) / win.length;
      if (avg <= 0) continue;
      const m = Number(hist[i].key.slice(5, 7));
      ratios.set(m, [...(ratios.get(m) ?? []), hist[i].cents / avg]);
    }
    for (let m = 1; m <= 12; m++) {
      const r = ratios.get(m);
      const mean = r?.length ? r.reduce((a, b) => a + b, 0) / r.length : 1;
      // Trust a month's pattern more with each year it has been seen.
      const w = r?.length ? r.length / (r.length + 1) : 0;
      season.set(m, Math.max(0.05, 1 - w + w * mean));
    }
    // Keep the year's average at 1.
    const avg = [...season.values()].reduce((a, b) => a + b, 0) / 12;
    for (const [m, v] of season) season.set(m, v / avg);
  }
  const sOf = (key: string) => (seasonal ? (season.get(Number(key.slice(5, 7))) ?? 1) : 1);

  // Growth from the last year at most, on a log scale so it reads as a percentage. Empty months count as small, not zero.
  // Months the business is closed for weather say nothing about its growth, so they're left out.
  const open = hist.filter((h) => !isClosed(h.key) || h.cents > 0);
  const recent = (open.length >= FORECAST_MIN_MONTHS ? open : hist).slice(-12);
  const mean = recent.reduce((a, b) => a + b.cents, 0) / recent.length;
  const floor = Math.max(100, mean * 0.05);
  const logs = recent.map((h) => Math.log(Math.max(floor, h.cents / sOf(h.key))));
  const line = fit(logs);
  // With a year behind them, compare against the same months last year instead: the season cancels out exactly.
  let slope = line.slope;
  if (seasonal) {
    const k = Math.min(12, hist.length - 12);
    const now = hist.slice(-k).reduce((a, b) => a + b.cents, 0);
    const then = hist.slice(-k - 12, hist.length - 12).reduce((a, b) => a + b.cents, 0);
    if (now > 0 && then > 0) slope = Math.log(now / then) / 12;
  }
  const growth = Math.max(-0.06, Math.min(0.15, Math.exp(slope) - 1));
  const sigma = Math.min(0.6, line.resid);

  // Where the business is now (season taken out): half the fitted line, half the last three months.
  const last3 = recent.slice(-3);
  const avg3 = last3.reduce((a, b) => a + b.cents / sOf(b.key), 0) / last3.length;
  let level = 0.5 * Math.exp(line.at(recent.length - 1)) + 0.5 * avg3;

  // Barriers already behind them: the best three-month stretch they've had.
  let best = 0;
  for (let i = 2; i < hist.length; i++) best = Math.max(best, (hist[i].cents + hist[i - 1].cents + hist[i - 2].cents) / 3);
  const brokenIn = new Map<number, string>();
  for (const b of BARRIERS) {
    for (let i = 2; i < hist.length; i++) {
      if ((hist[i].cents + hist[i - 1].cents + hist[i - 2].cents) / 3 >= b.cents) {
        brokenIn.set(b.cents, hist[i].key);
        break;
      }
    }
  }

  const lastKey = hist[hist.length - 1].key;
  // Changes already in the past are in the real numbers; only the ones still to come move the forecast.
  const ahead = changes.filter((c) => c.month > lastKey);
  const months: ForecastMonth[] = [];
  const expectedIn = new Map<number, string>();
  let boostLeft = 0;
  // Already running above a wall they haven't held for three months: they're breaking it right now.
  for (const b of BARRIERS) {
    if (level >= b.cents && !brokenIn.has(b.cents)) {
      expectedIn.set(b.cents, addMonth(lastKey, 1));
      boostLeft = BOOST_MONTHS;
    }
  }
  let lift = 1;
  for (let t = 1; t <= horizon; t++) {
    const key = addMonth(lastKey, t);
    const here = ahead.filter((c) => c.month === key).map((c) => c.label);
    // Closed for the season: nothing comes in and the business doesn't grow, but planned hires still count when it reopens.
    if (isClosed(key)) {
      lift = planLift(ahead, key);
      months.push({ key, expected: 0, low: 0, high: 0, closed: true, changes: here.length ? here : undefined });
      continue;
    }
    const prevLift = lift;
    lift = planLift(ahead, key);
    let g = growth;
    if (growth > 0) {
      const wall = BARRIERS.find((b) => b.cents > level * lift);
      if (boostLeft > 0) {
        g = growth * BOOST;
        boostLeft--;
      } else if (wall && level * lift >= wall.cents * NEAR && lift === prevLift) g = growth * DRAG;
    }
    const before = level * prevLift;
    level = Math.max(level * (1 + g), avg3 * 0.4);
    const now = level * lift;
    // Broke through a barrier: the new crew or truck fills up and growth jumps for a few months. When a planned
    // hire is what broke it, the hire is the jump, so it isn't counted twice.
    for (const b of BARRIERS) {
      if (before < b.cents && now >= b.cents && !brokenIn.has(b.cents) && !expectedIn.has(b.cents)) {
        expectedIn.set(b.cents, key);
        if (lift === prevLift) boostLeft = BOOST_MONTHS;
      }
    }
    const s = sOf(key);
    const spread = Math.exp(sigma * Math.sqrt(t) * 0.8);
    const e = now * s;
    months.push({ key, expected: Math.round(e), low: Math.round(e / spread), high: Math.round(e * spread), changes: here.length ? here : undefined });
  }

  const sum = (f: (m: ForecastMonth) => number) => months.reduce((a, m) => a + f(m), 0);
  let nextSet = false;
  const barriers: BarrierState[] = BARRIERS.map((b) => {
    const broken = brokenIn.get(b.cents) ?? null;
    let status: BarrierState["status"] = "later";
    if (broken) status = "broken";
    else if (!nextSet) {
      status = "next";
      nextSet = true;
    }
    return { ...b, status, brokenIn: broken, expectedIn: expectedIn.get(b.cents) ?? null };
  });
  // Only show the ladder up to a little past where the forecast ends.
  const top = Math.max(best, months[months.length - 1].high);
  const shown = barriers.filter((b, i) => b.status !== "later" || (i > 0 && BARRIERS[i - 1].cents <= top));

  return {
    status: "ready",
    growth,
    seasonal,
    months,
    total: { expected: sum((m) => m.expected), low: sum((m) => m.low), high: sum((m) => m.high) },
    lastYear: hist.slice(-12).reduce((a, b) => a + b.cents, 0),
    barriers: shown,
  };
}

/**
 * What this month "should" bring in, by the forecast made from the months before it, against how it's going.
 * `soFar` is revenue so far this month and `elapsed` the share of the month gone (0–1).
 */
export function monthPace(expected: number, soFar: number, elapsed: number) {
  const e = Math.min(1, Math.max(0.03, elapsed));
  const pace = Math.round(soFar / e);
  // In the first week a single job swings the projection wildly, so it isn't shown yet.
  return { expected, soFar, pace, ahead: expected > 0 ? pace / expected - 1 : 0, beaten: soFar >= expected && expected > 0, early: e < 0.25 };
}
