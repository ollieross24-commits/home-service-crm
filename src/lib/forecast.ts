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

export type Barrier = { cents: number; label: string; /** What usually gets a business past it, most important first. */ how: string[] };

/** Monthly revenue levels where service businesses commonly plateau, and what usually gets them past it. */
export const BARRIERS: Barrier[] = [
  { cents: 500_000, label: "Side job to full-time", how: ["Work it full days, not evenings", "Get a reliable truck and the right gear", "Ask every happy customer for a review and a referral"] },
  { cents: 1_000_000, label: "Owner doing the work: past this you need a helper", how: ["Hire a helper so you finish two houses in the time of one", "Book your schedule two weeks out before you hire", "Raise prices on your busiest days"] },
  { cents: 1_700_000, label: "About $200k a year: you're on the tools all day", how: ["Step off the tools one day a week to quote and sell", "Train your helper to run a job without you", "Sell service plans so next year starts half booked"] },
  { cents: 2_500_000, label: "First full crew", how: ["Promote a crew lead and pay them a bit more", "Buy a second truck or trailer", "Write down how every job is done so a new hire can follow it"] },
  { cents: 3_500_000, label: "One crew is full", how: ["Hire for a second crew before the first is maxed", "Spend a set amount on ads every month, not only when it's slow", "Have someone else answer the phone and book"] },
  { cents: 5_000_000, label: "Second crew and someone booking jobs", how: ["Hire an office person to book, invoice and chase payment", "Put door-knocking or a sales rep on a weekly target", "Track profit per job and drop the jobs that lose money"] },
  { cents: 8_500_000, label: "About $1M a year: office staff and systems", how: ["Run everything through one system: quotes, jobs, invoices, pay", "Hold a weekly numbers meeting with your crew leads", "Get a bookkeeper and a monthly profit report"] },
  { cents: 12_500_000, label: "About $1.5M a year: crew leads run the day", how: ["Hire an operations manager to run the schedule and crews", "Pay crew leads a bonus on quality and on-time jobs", "Add a service you can sell to the customers you already have"] },
  { cents: 16_500_000, label: "About $2M a year: managers running crews", how: ["Have a manager own each area: sales, operations, office", "Build a hiring pipeline so you're never short a tech", "Plan the year: hires, trucks and ad spend by month"] },
  { cents: 25_000_000, label: "About $3M a year: a marketing machine", how: ["Hire someone whose whole job is getting leads", "Know your cost per lead and per sale for every channel", "Lock in commercial and recurring contracts"] },
  { cents: 42_000_000, label: "About $5M a year: a second location", how: ["Open a second location with a proven manager", "Copy what works in the first one exactly", "Keep the numbers for each location separate"] },
];

/** How much growth slows just under a barrier, how close counts as "just under", and the jump after it. */
const DRAG = 0.3;
const NEAR = 0.82;
const BOOST = 2.2;
const BOOST_MONTHS = 4;

export type ForecastMonth = { key: string; expected: number; low: number; high: number; closed?: boolean; changes?: string[] };

/** What the owner knows is coming: months they close for weather, and changes like hiring that lift revenue. */
export type PlannedChange = {
  id: string;
  month: string;
  kind: ChangeKind;
  label: string;
  /** Lift to monthly revenue once it's settled in, as a fraction (0.4 = +40%). Used for price rises. */
  effect: number;
  /** Revenue added each month once it's settled in, in cents. Worked out from `qty` for hires and trucks. */
  addCents?: number;
  /** What the owner typed: jobs a day for a tech or truck, quotes a week for a rep, percent for prices, $ for other. */
  qty?: number;
};
export type ChangeKind = "tech" | "rep" | "truck" | "price" | "other";
/** New service plans expected each month, and what one plan brings in per month. */
export type PlanGrowth = { perMonth: number; monthlyCents: number };
export type ForecastPlan = { closedMonths?: number[]; changes?: PlannedChange[]; planGrowth?: PlanGrowth | null; /** How busy each month usually is (January first, 1 is normal), for a business without two years of history. */ seasons?: number[]; /** The least the range may widen, for a forecast that isn't built on real months. */ minSpread?: number };

/** Things the owner knows about their business that turn a change into dollars. */
export type BusinessFacts = { avgJobCents: number; workDaysPerWeek: number; winRate: number; monthlyCents: number };

/**
 * Each kind of change, asked about in plain terms. `qty` is what the owner fills in; `dollars` turns it into
 * monthly revenue. Nobody knows that a tech is "+40%", but they know a tech can do about 3 houses a day.
 */
export const CHANGE_KINDS: { kind: ChangeKind; name: string; ask: string; unit: string; qty: number; effect: number }[] = [
  { kind: "tech", name: "Hire a technician", ask: "Houses a day they'll do", unit: "a day", qty: 3, effect: 0 },
  { kind: "rep", name: "Hire a sales rep", ask: "Quotes a week they'll give", unit: "a week", qty: 15, effect: 0 },
  { kind: "truck", name: "New truck or equipment", ask: "Extra houses a week it allows", unit: "a week", qty: 5, effect: 0 },
  { kind: "price", name: "Raise prices", ask: "Price rise", unit: "%", qty: 5, effect: 0.05 },
  { kind: "other", name: "Something else", ask: "Extra revenue a month", unit: "$", qty: 1000, effect: 0 },
];

export const WEEKS_PER_MONTH = 52 / 12;

/** Monthly revenue a change adds once it's settled in, from what the owner typed. */
export function changeDollars(kind: ChangeKind, qty: number, f: BusinessFacts) {
  const q = Math.max(0, qty || 0);
  if (kind === "tech") return Math.round(q * f.workDaysPerWeek * WEEKS_PER_MONTH * f.avgJobCents);
  if (kind === "rep") return Math.round(q * f.winRate * WEEKS_PER_MONTH * f.avgJobCents);
  if (kind === "truck") return Math.round(q * WEEKS_PER_MONTH * f.avgJobCents);
  if (kind === "price") return Math.round((f.monthlyCents * q) / 100);
  return Math.round(q * 100);
}

/** Works out each change's dollars from what the owner typed, using today's numbers for the business. */
export function resolveChanges(changes: PlannedChange[], f: BusinessFacts): PlannedChange[] {
  return changes.map((c) => {
    if (c.qty === undefined || c.qty === null) return c; // saved before changes were asked in plain terms: a percent
    if (c.kind === "price") return { ...c, effect: c.qty / 100, addCents: 0 };
    return { ...c, effect: 0, addCents: changeDollars(c.kind, c.qty, f) };
  });
}

/** Extra revenue from planned changes in a month: half in the first month while it settles in, all of it after. */
export function planAdd(changes: PlannedChange[], key: string) {
  let add = 0;
  for (const c of changes) {
    if (c.month > key || !c.addCents) continue;
    add += c.month === key ? c.addCents / 2 : c.addCents;
  }
  return add;
}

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
      /** Revenue in the year from service plans signed from now on (already inside the months above). */
      newPlansCents: number;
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
  // Without two years, what the owner says about their year stands in. With enough months to compare, it only counts
  // as far as it makes the real months line up better.
  const told = !seasonal && plan.seasons?.length === 12 && plan.seasons.every((x) => x > 0 && Number.isFinite(x)) ? plan.seasons : null;
  if (told) {
    const months = hist.filter((h) => h.cents > 0);
    const off = (w: number) => fit(months.map((h) => Math.log(h.cents / told[Number(h.key.slice(5, 7)) - 1] ** w))).resid;
    const weight = months.length < 6 ? 1 : [1, 0.5, 0].reduce((best, w) => (off(w) < off(best) - 1e-9 ? w : best));
    told.forEach((x, i) => season.set(i + 1, x ** weight));
  }
  const sOf = (key: string) => season.get(Number(key.slice(5, 7))) ?? 1;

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
  // A season somebody described can turn a flat stretch into growth on paper. Only growth that's there both ways counts.
  if (told) {
    const plain = fit(recent.map((h) => Math.log(Math.max(floor, h.cents)))).slope;
    slope = slope * plain <= 0 ? 0 : Math.abs(slope) < Math.abs(plain) ? slope : plain;
  }
  const growth = Math.max(-0.06, Math.min(0.15, Math.exp(slope) - 1));
  const sigma = Math.max(plan.minSpread ?? 0, Math.min(0.6, line.resid));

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
  let add = 0;
  const pg = plan.planGrowth && plan.planGrowth.perMonth > 0 && plan.planGrowth.monthlyCents > 0 ? plan.planGrowth : null;
  // New service plans stack up: each month's signings keep paying every month after.
  const plansAdd = (t: number) => (pg ? pg.perMonth * t * pg.monthlyCents : 0);
  let planCents = 0;
  for (let t = 1; t <= horizon; t++) {
    const key = addMonth(lastKey, t);
    const here = ahead.filter((c) => c.month === key).map((c) => c.label);
    // Closed for the season: nothing comes in and the business doesn't grow, but planned hires still count when it reopens.
    if (isClosed(key)) {
      lift = planLift(ahead, key);
      add = planAdd(ahead, key) + plansAdd(t);
      months.push({ key, expected: 0, low: 0, high: 0, closed: true, changes: here.length ? here : undefined });
      continue;
    }
    const prevLift = lift;
    const prevAdd = add;
    lift = planLift(ahead, key);
    add = planAdd(ahead, key) + plansAdd(t);
    const steady = lift === prevLift && planAdd(ahead, key) === planAdd(ahead, addMonth(key, -1));
    let g = growth;
    if (growth > 0) {
      const wall = BARRIERS.find((b) => b.cents > level * lift + add);
      if (boostLeft > 0) {
        g = growth * BOOST;
        boostLeft--;
      } else if (wall && level * lift + add >= wall.cents * NEAR && steady) g = growth * DRAG;
    }
    const before = level * prevLift + prevAdd;
    level = Math.max(level * (1 + g), avg3 * 0.4);
    const now = level * lift + add;
    planCents += plansAdd(t) * sOf(key);
    // Broke through a barrier: the new crew or truck fills up and growth jumps for a few months. When a planned
    // hire is what broke it, the hire is the jump, so it isn't counted twice.
    for (const b of BARRIERS) {
      if (before < b.cents && now >= b.cents && !brokenIn.has(b.cents) && !expectedIn.has(b.cents)) {
        expectedIn.set(b.cents, key);
        if (steady) boostLeft = BOOST_MONTHS;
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
    newPlansCents: Math.round(planCents),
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
