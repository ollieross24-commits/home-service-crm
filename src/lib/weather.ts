/**
 * Weather for planning outdoor work, read from MET Norway's Locationforecast (free, no key; credit "MET Norway").
 *
 * Everything here is pure: the server fetches and caches forecasts, and the dashboard, calendar, booking form,
 * My day and the tests all read them through these helpers, so a day is never "wet" on one screen and "dry" on
 * another.
 */
import { TZDate } from "@date-fns/tz";

const HOUR = 3600_000;

/** One forecast time step, trimmed to what a crew cares about. */
export type WxPoint = {
  /** Time of the step, ISO UTC. The p1/p6 periods start here. */
  t: string;
  /** Air temperature, °C. */
  temp: number | null;
  /** Mean wind speed, m/s (the forecast's steady wind, not gusts). */
  wind: number | null;
  /** Rain or snow (as water) over the next hour, mm, and that hour's weather symbol. Only the first ~2.5 days. */
  p1?: number;
  s1?: string;
  /** Rain or snow over the next six hours, mm, and that period's weather symbol. */
  p6?: number;
  s6?: string;
};

export type WxCell = { key: string; lat: number; lng: number };

/**
 * Forecasts are shared by everything in the same 0.1° cell (about 11 km north to south), so an exact address
 * never leaves the app and nearby jobs reuse one download.
 */
export function wxCell(lat: number | null | undefined, lng: number | null | undefined): WxCell | null {
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  const la = Math.round(lat * 10) / 10;
  const lo = Math.round(lng * 10) / 10;
  return { key: `${la.toFixed(1)},${lo.toFixed(1)}`, lat: la, lng: lo };
}

type MetPeriod = { summary?: { symbol_code?: unknown }; details?: { precipitation_amount?: unknown } };
type MetStep = {
  time?: unknown;
  data?: { instant?: { details?: { air_temperature?: unknown; wind_speed?: unknown } }; next_1_hours?: MetPeriod; next_6_hours?: MetPeriod };
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sym = (p: MetPeriod | undefined) => (typeof p?.summary?.symbol_code === "string" ? p.summary.symbol_code : undefined);

/** Reads a Locationforecast 2.0 response (compact or complete). Null when it doesn't look like one. */
export function parseMet(json: unknown): WxPoint[] | null {
  const series = (json as { properties?: { timeseries?: unknown } } | null)?.properties?.timeseries;
  if (!Array.isArray(series)) return null;
  const out: WxPoint[] = [];
  for (const step of series as MetStep[]) {
    const time = typeof step?.time === "string" ? Date.parse(step.time) : NaN;
    if (Number.isNaN(time)) continue;
    const d = step.data ?? {};
    const p: WxPoint = { t: new Date(time).toISOString(), temp: num(d.instant?.details?.air_temperature), wind: num(d.instant?.details?.wind_speed) };
    const p1 = num(d.next_1_hours?.details?.precipitation_amount);
    const s1 = sym(d.next_1_hours);
    const p6 = num(d.next_6_hours?.details?.precipitation_amount);
    const s6 = sym(d.next_6_hours);
    if (p1 != null) p.p1 = p1;
    if (s1) p.s1 = s1;
    if (p6 != null) p.p6 = p6;
    if (s6) p.s6 = s6;
    out.push(p);
  }
  out.sort((a, b) => a.t.localeCompare(b.t));
  return out.length ? out : null;
}

type Period = { from: number; to: number; mm: number; sym: string | null };

/**
 * Precipitation periods that never overlap: hourly where the forecast has hours, then six-hour blocks. Each
 * hourly step also carries a six-hour total that overlaps its neighbours, so those are only used after the hours
 * run out, and only for the part not already covered.
 */
function periods(points: readonly WxPoint[]): Period[] {
  const out: Period[] = [];
  let cursor = -Infinity;
  for (const p of points) {
    if (p.p1 == null) continue;
    const from = Date.parse(p.t);
    out.push({ from, to: from + HOUR, mm: p.p1, sym: p.s1 ?? null });
    cursor = Math.max(cursor, from + HOUR);
  }
  for (const p of points) {
    if (p.p6 == null) continue;
    const from = Date.parse(p.t);
    const to = from + 6 * HOUR;
    if (to <= cursor) continue;
    const start = Math.max(from, cursor);
    out.push({ from: start, to, mm: (p.p6 * (to - start)) / (to - from), sym: p.s6 ?? null });
    cursor = to;
  }
  return out.sort((a, b) => a.from - b.from);
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Straight-line reading between the two forecast steps around `at`; null outside the forecast. */
function valueAt(series: readonly Series[number][], at: number): number | null {
  for (let i = 0; i < series.length; i++) {
    const b = series[i];
    if (b.t === at) return b.v;
    if (b.t > at) {
      if (i === 0) return null;
      const a = series[i - 1];
      return a.v + ((b.v - a.v) * (at - a.t)) / (b.t - a.t);
    }
  }
  return null;
}

function rangeIn(series: readonly { t: number; v: number }[], from: number, to: number): { min: number; max: number } | null {
  const vals = series.filter((p) => p.t >= from && p.t <= to).map((p) => p.v);
  for (const edge of [from, to]) {
    const v = valueAt(series, edge);
    if (v != null) vals.push(v);
  }
  return vals.length ? { min: Math.min(...vals), max: Math.max(...vals) } : null;
}

export type WxKind = "clear" | "fair" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "sleet" | "snow" | "thunder";
export type WxSky = { code: string; kind: WxKind; label: string };

const WORDS: Record<string, string> = {
  clearsky: "sunny",
  fair: "mostly sunny",
  partlycloudy: "partly cloudy",
  cloudy: "cloudy",
  fog: "fog",
  light: "light",
  heavy: "heavy",
  rain: "rain",
  sleet: "sleet",
  snow: "snow",
  showers: "showers",
  and: "and",
  thunder: "thunder",
};

/** What a MET symbol code ("lightrainshowers_day") means, for an icon and a label. Work happens in daylight, so day words. */
export function skyOf(code: string): WxSky {
  // MET spells two codes "lightss…"; they mean light sleet or snow showers.
  const base = code.replace(/_(day|night|polartwilight)$/, "").replace("lightss", "lights");
  const kind: WxKind = base.includes("thunder")
    ? "thunder"
    : base.includes("snow")
      ? "snow"
      : base.includes("sleet")
        ? "sleet"
        : base.includes("rain")
          ? base.startsWith("light")
            ? "drizzle"
            : "rain"
          : base === "fog"
            ? "fog"
            : base === "clearsky"
              ? "clear"
              : base === "fair"
                ? "fair"
                : base === "partlycloudy"
                  ? "partly"
                  : "cloudy";
  const words = base.match(/clearsky|partlycloudy|cloudy|fair|fog|light|heavy|rain|sleet|snow|showers|and|thunder/g) ?? ["cloudy"];
  const text = words.map((w) => WORDS[w]).join(" ");
  return { code: base, kind, label: text.charAt(0).toUpperCase() + text.slice(1) };
}

const WET_KINDS: ReadonlySet<WxKind> = new Set(["drizzle", "rain", "sleet", "snow", "thunder"]);
export const isWetKind = (k: WxKind) => WET_KINDS.has(k);

/** Below this much in a window, call it dry. */
export const WET_MM = 0.5;

export type WxSummary = {
  /** Rain, sleet or snow (as water) expected in the window, mm. */
  mm: number;
  /** Warmest and coldest in the window, °C. */
  hi: number | null;
  lo: number | null;
  /** Strongest steady wind in the window, km/h. */
  wind: number | null;
  sky: WxSky;
  /** The window started before the forecast does (later today, say), so this covers only its rest. */
  partial: boolean;
};

type Series = { t: number; v: number }[];
type Prepared = { ps: Period[]; first: number; last: number; temps: Series; winds: Series };

/** Periods and series per forecast, worked out once: the move planner summarizes the same forecast thousands of times. */
const prepared = new WeakMap<readonly WxPoint[], Prepared>();
function prep(points: readonly WxPoint[]): Prepared {
  let p = prepared.get(points);
  if (!p) {
    const ps = periods(points);
    const first = Date.parse(points[0].t);
    p = {
      ps,
      first,
      last: ps.length ? ps[ps.length - 1].to : first,
      temps: points.flatMap((x) => (x.temp == null ? [] : [{ t: Date.parse(x.t), v: x.temp }])),
      winds: points.flatMap((x) => (x.wind == null ? [] : [{ t: Date.parse(x.t), v: x.wind * 3.6 }])),
    };
    prepared.set(points, p);
  }
  return p;
}

/** The weather over a stretch of time (a working day, or a job's booked hours). Null when the forecast doesn't reach it. */
export function summarize(points: readonly WxPoint[], from: number, to: number): WxSummary | null {
  if (!points.length || !(to > from)) return null;
  const { ps, first, last, temps: tempSeries, winds: windSeries } = prep(points);
  const a = Math.max(from, first);
  const b = Math.min(to, last);
  // Needs at least half an hour of forecast, and the end of the window has to be inside it.
  if (b - a < HOUR / 2 || to > last) return null;

  let mm = 0;
  let wetMm = 0;
  let wetCode: string | null = null;
  const skyTime = new Map<string, number>();
  for (const p of ps) {
    const ov = overlap(p.from, p.to, a, b);
    if (ov <= 0) continue;
    const share = (p.mm * ov) / (p.to - p.from);
    mm += share;
    if (!p.sym) continue;
    if (share > wetMm && isWetKind(skyOf(p.sym).kind)) {
      wetMm = share;
      wetCode = p.sym;
    }
    skyTime.set(p.sym, (skyTime.get(p.sym) ?? 0) + ov);
  }
  const temps = rangeIn(tempSeries, a, b);
  const winds = rangeIn(windSeries, a, b);
  // Wet: the period that brings the most rain names it. Dry: the sky that lasts longest.
  let sky: WxSky;
  if (mm >= WET_MM && wetCode) sky = skyOf(wetCode);
  else if (mm >= 1) sky = skyOf(temps && temps.max <= 0 ? "lightsnow" : "lightrain");
  else {
    let best: string | null = null;
    for (const [code, ms] of skyTime) if (!best || ms > skyTime.get(best)!) best = code;
    sky = skyOf(best ?? "cloudy");
  }
  return { mm: Math.round(mm * 10) / 10, hi: temps?.max ?? null, lo: temps?.min ?? null, wind: winds?.max ?? null, sky, partial: from < first - HOUR / 2 };
}

/** The last moment the forecast says anything about. */
export function forecastEnd(points: readonly WxPoint[]): number | null {
  if (!points.length) return null;
  const { ps, last } = prep(points);
  return ps.length ? last : null;
}

/** When weather gets in the way of a trade's work. */
export type WxRules = {
  /** Warn when this much rain or snow (mm) is due in working hours, or in a job's booked time. Null: never. */
  rainMm: number | null;
  /** Warn when the steady wind reaches this, km/h (ladders, roofs, soft-wash drift). Null: never. */
  windKmh: number | null;
  /** Warn when it stays colder than this, °C (water freezes on glass and siding). Null: never. */
  coldC: number | null;
};

/** Starting points per trade. Vending is indoors, so it gets no warnings. */
export const TRADE_WX_RULES: Record<string, WxRules | null> = {
  exterior_cleaning: { rainMm: 3, windKmh: 40, coldC: 0 },
  holiday_lighting: { rainMm: 5, windKmh: 35, coldC: -15 },
  bin_cleaning: { rainMm: 10, windKmh: 60, coldC: -5 },
  car_detailing: { rainMm: 1, windKmh: 50, coldC: 2 },
  // Snow is the job, not a reason to stop: only a blizzard's wind or extreme cold would.
  snow_clearing: { rainMm: 100, windKmh: 90, coldC: -30 },
  vending: null,
};

/** Saved per business in its settings. A missing field means "use the trade's default"; null means "never warn". */
export type WxSettings = { off?: boolean; rainMm?: number | null; windKmh?: number | null; coldC?: number | null };

/** Trade defaults for a business; with several trades, the strictest of each. Null when no trade works outside. */
export function tradeWxRules(industries: readonly string[] | undefined): WxRules | null {
  const list = (industries?.length ? industries : ["exterior_cleaning"]).map((i) => TRADE_WX_RULES[i]).filter((r): r is WxRules => Boolean(r));
  if (!list.length) return null;
  const pick = (vals: (number | null)[], f: (...n: number[]) => number) => {
    const set = vals.filter((v): v is number => v != null);
    return set.length ? f(...set) : null;
  };
  return {
    rainMm: pick(list.map((r) => r.rainMm), Math.min),
    windKmh: pick(list.map((r) => r.windKmh), Math.min),
    coldC: pick(list.map((r) => r.coldC), Math.max),
  };
}

/** The rules a business actually uses: its saved settings over its trade defaults. Null when warnings are off. */
export function wxRules(industries: readonly string[] | undefined, saved: WxSettings | undefined | null): WxRules | null {
  if (saved?.off) return null;
  const base = tradeWxRules(industries) ?? { rainMm: null, windKmh: null, coldC: null };
  const rules: WxRules = {
    rainMm: saved?.rainMm !== undefined ? saved.rainMm : base.rainMm,
    windKmh: saved?.windKmh !== undefined ? saved.windKmh : base.windKmh,
    coldC: saved?.coldC !== undefined ? saved.coldC : base.coldC,
  };
  return rules.rainMm == null && rules.windKmh == null && rules.coldC == null ? null : rules;
}

export type WxLevel = "ok" | "watch" | "bad";
export type WxVerdict = { level: WxLevel; reasons: string[] };
/** The weather over a stretch of time and whether work should go ahead in it. */
export type WxView = { summary: WxSummary; verdict: WxVerdict };

const OK: WxVerdict = { level: "ok", reasons: [] };

/** Should work go ahead in this weather? "bad" means probably not; "watch" means it's close. */
export function judge(s: WxSummary | null | undefined, rules: WxRules | null | undefined): WxVerdict {
  if (!s || !rules) return OK;
  const bad: string[] = [];
  const watch: string[] = [];
  const wetWord = isWetKind(s.sky.kind) ? s.sky.label : "Rain";
  if (s.sky.kind === "thunder") bad.push("Thunderstorms");
  else if (rules.rainMm != null) {
    if (s.mm >= Math.max(rules.rainMm, 0.1)) bad.push(`${wetWord}, ${mmLabel(s.mm)}`);
    else if (s.mm >= Math.max(WET_MM, rules.rainMm / 2)) watch.push(`${wetWord}, ${mmLabel(s.mm)}`);
  }
  if (rules.windKmh != null && s.wind != null) {
    if (s.wind >= rules.windKmh) bad.push(`Wind ${Math.round(s.wind)} km/h`);
    else if (s.wind >= rules.windKmh * 0.8) watch.push(`Wind ${Math.round(s.wind)} km/h`);
  }
  if (rules.coldC != null && s.hi != null && s.hi < rules.coldC) bad.push(`Only ${degLabel(s.hi)}`);
  if (bad.length) return { level: "bad", reasons: [...bad, ...watch] };
  if (watch.length) return { level: "watch", reasons: watch };
  return OK;
}

export const degLabel = (c: number) => `${Math.round(c) || 0}°`;
export const mmLabel = (mm: number) => (mm < 0.95 ? `${Math.max(0.1, Math.round(mm * 10) / 10)} mm` : `${Math.round(mm)} mm`);

/** Opening hours of one day, "HH:MM". Matches the business-hours setting. */
export type WxHours = { open: string; close: string } | null | undefined;
export type WxWeekHours = Partial<Record<"sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat", WxHours>>;

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
/** When nobody set hours for a day (or it's a closed day), judge it by a normal working day. */
export const DEFAULT_WORK: [number, number] = [8 * 60, 17 * 60];

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** The UTC time of a local clock time (minutes after midnight) on a local day, YYYY-MM-DD. */
export function localMs(day: string, minutes: number, tz: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, 0, tz).getTime();
}

/** Working hours of a local day as UTC times: the business's hours, or 8 to 5 on days without any. */
export function workWindow(day: string, tz: string, hours: WxWeekHours | null | undefined): [number, number] {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  const h = hours?.[DAY_KEYS[dow]];
  let [open, close] = DEFAULT_WORK;
  if (h && toMin(h.close) > toMin(h.open)) [open, close] = [toMin(h.open), toMin(h.close)];
  return [localMs(day, open, tz), localMs(day, close, tz)];
}

export type WxDay = { day: string; from: number; to: number; summary: WxSummary | null; verdict: WxVerdict };

/** One summary per local day over working hours, for a strip of days. */
export function forecastDays(points: readonly WxPoint[], days: readonly string[], tz: string, hours: WxWeekHours | null | undefined, rules: WxRules | null): WxDay[] {
  return days.map((day) => {
    const [from, to] = workWindow(day, tz, hours);
    const summary = summarize(points, from, to);
    return { day, from, to, summary, verdict: judge(summary, rules) };
  });
}

/** Short words for a summary: "Light rain · 4 mm · 25 km/h". */
export function summaryLine(s: WxSummary): string {
  const parts = [s.sky.label];
  if (s.mm >= 0.1 && (isWetKind(s.sky.kind) || s.mm >= WET_MM)) parts.push(mmLabel(s.mm));
  if (s.wind != null && s.wind >= 25) parts.push(`${Math.round(s.wind)} km/h`);
  return parts.join(" · ");
}
