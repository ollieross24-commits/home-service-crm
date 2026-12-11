import { describe, expect, it } from "vitest";
import fixture from "../fixtures/met-halifax.json";
import {
  DEFAULT_WORK,
  forecastDays,
  forecastEnd,
  judge,
  localMs,
  parseMet,
  skyOf,
  summarize,
  summaryLine,
  tradeWxRules,
  workWindow,
  wxCell,
  wxRules,
  type WxSummary,
} from "@/lib/weather";

// A real MET Norway forecast for Halifax, fetched 2026-12-11 and cut down to the fields the app reads:
// sleet all day on the 11th, dry 12th–14th, a big rainstorm on the 15th, hourly steps until 13 Dec 12:00 UTC.
const points = parseMet(fixture)!;
const TZ = "America/Halifax";
const HOURS = { mon: { open: "08:00", close: "17:00" }, tue: { open: "08:00", close: "17:00" }, sun: null };

describe("parseMet", () => {
  it("reads every step, oldest first, with hourly and six-hour periods", () => {
    expect(points).toHaveLength(90);
    expect(points[0]).toEqual({ t: "2026-12-10T23:00:00.000Z", temp: 0.1, wind: 2.4, p1: 0, s1: "partlycloudy_night", p6: 0, s6: "partlycloudy_night" });
    // The last hourly step has no six-hour total; the first six-hourly step has no hourly one.
    const tail = points.find((p) => p.t === "2026-12-13T11:00:00.000Z")!;
    expect(tail.p1).toBe(0);
    expect(tail.p6).toBeUndefined();
    const sixHourly = points.find((p) => p.t === "2026-12-13T12:00:00.000Z")!;
    expect(sixHourly.p1).toBeUndefined();
    expect(sixHourly.p6).toBe(0);
  });

  it("refuses anything that isn't a forecast", () => {
    expect(parseMet(null)).toBeNull();
    expect(parseMet({})).toBeNull();
    expect(parseMet({ properties: { timeseries: [] } })).toBeNull();
    expect(parseMet({ properties: { timeseries: [{ time: "nope" }] } })).toBeNull();
    expect(parseMet({ properties: { timeseries: [{ time: "2026-12-11T00:00:00Z", data: { instant: { details: { air_temperature: "warm" } } } }] } })).toEqual([
      { t: "2026-12-11T00:00:00.000Z", temp: null, wind: null },
    ]);
  });
});

describe("wxCell", () => {
  it("rounds to a 0.1 degree cell so nearby jobs share a forecast and no address leaves the app", () => {
    expect(wxCell(46.2382, -63.1311)).toEqual({ key: "46.2,-63.1", lat: 46.2, lng: -63.1 });
    expect(wxCell(46.25, -63.149)?.key).toBe("46.3,-63.1");
  });

  it("skips missing or impossible coordinates", () => {
    expect(wxCell(null, -63)).toBeNull();
    expect(wxCell(46, undefined)).toBeNull();
    expect(wxCell(0, 0)).toBeNull();
    expect(wxCell(91, 0)).toBeNull();
    expect(wxCell(Number.NaN, 0)).toBeNull();
  });
});

describe("skyOf", () => {
  it("names symbols in daytime words", () => {
    expect(skyOf("clearsky_day")).toEqual({ code: "clearsky", kind: "clear", label: "Sunny" });
    expect(skyOf("fair_night")).toMatchObject({ kind: "fair", label: "Mostly sunny" });
    expect(skyOf("partlycloudy_day")).toMatchObject({ kind: "partly", label: "Partly cloudy" });
    expect(skyOf("lightrainshowers_day")).toMatchObject({ kind: "drizzle", label: "Light rain showers" });
    expect(skyOf("heavyrain")).toMatchObject({ kind: "rain", label: "Heavy rain" });
    expect(skyOf("heavysnowshowers_polartwilight")).toMatchObject({ kind: "snow", label: "Heavy snow showers" });
    expect(skyOf("sleet")).toMatchObject({ kind: "sleet", label: "Sleet" });
    expect(skyOf("rainandthunder")).toMatchObject({ kind: "thunder", label: "Rain and thunder" });
    expect(skyOf("fog")).toMatchObject({ kind: "fog", label: "Fog" });
  });

  it("reads MET's two misspelled codes", () => {
    expect(skyOf("lightssleetshowersandthunder_day")).toMatchObject({ kind: "thunder", label: "Light sleet showers and thunder" });
    expect(skyOf("lightssnowshowersandthunder_night")).toMatchObject({ kind: "thunder", label: "Light snow showers and thunder" });
  });
});

describe("summarize", () => {
  const day = (d: string) => workWindow(d, TZ, HOURS);

  it("adds up the rain in working hours from the hourly steps", () => {
    const s = summarize(points, ...day("2026-12-11"))!;
    expect(s.mm).toBeCloseTo(8.8, 1);
    expect(s.sky.kind).toBe("sleet");
    expect(s.hi).toBeCloseTo(1.4, 1);
    expect(s.lo).toBeCloseTo(1.0, 1);
    expect(Math.round(s.wind!)).toBe(26);
    expect(s.partial).toBe(false);
  });

  it("shares a six-hour period's rain by how much of it falls in the window", () => {
    // 8 am to 5 pm in Halifax is 12:00 to 21:00 UTC: all of the 12–18 block (18.4 mm) and half of 18–24 (22.4 mm).
    const s = summarize(points, ...day("2026-12-15"))!;
    expect(s.mm).toBeCloseTo(18.4 + 22.4 / 2, 1);
    expect(s.sky).toMatchObject({ kind: "rain", label: "Heavy rain" });
  });

  it("never counts the same rain twice where hourly and six-hour steps meet", () => {
    const hourly = points.reduce((t, p) => t + (p.p1 ?? 0), 0);
    const sixHourly = points.filter((p) => p.p1 === undefined).reduce((t, p) => t + (p.p6 ?? 0), 0);
    const all = summarize(points, Date.parse(points[0].t), forecastEnd(points)!)!;
    expect(all.mm).toBeCloseTo(hourly + sixHourly, 1);
  });

  it("calls a dry day by its longest-lasting sky", () => {
    const s = summarize(points, ...day("2026-12-13"))!;
    expect(s.mm).toBe(0);
    expect(s.sky.label).toBe("Sunny");
  });

  it("knows where the forecast ends", () => {
    expect(new Date(forecastEnd(points)!).toISOString()).toBe("2026-12-20T12:00:00.000Z");
    expect(summarize(points, ...day("2026-12-20"))).toBeNull();
    expect(summarize(points, ...day("2026-12-09"))).toBeNull();
    expect(summarize([], ...day("2026-12-12"))).toBeNull();
  });

  it("covers just the rest of a day that's already under way", () => {
    // Working hours on the 10th end at 21:00 UTC, before the forecast starts at 23:00.
    expect(summarize(points, ...day("2026-12-10"))).toBeNull();
    const evening = summarize(points, Date.parse("2026-12-10T20:00:00Z"), Date.parse("2026-12-11T02:00:00Z"))!;
    expect(evening.partial).toBe(true);
  });

  it("reads a job's own hours, between six-hour steps", () => {
    // 10 to 11 am on the 14th: halfway between the 12:00 and 18:00 UTC readings.
    const s = summarize(points, localMs("2026-12-14", 600, TZ), localMs("2026-12-14", 660, TZ))!;
    expect(s.mm).toBe(0);
    expect(s.hi).not.toBeNull();
    expect(s.hi! - s.lo!).toBeLessThan(3);
  });
});

describe("rules", () => {
  it("starts from the trade", () => {
    expect(tradeWxRules(["exterior_cleaning"])).toEqual({ rainMm: 3, windKmh: 40, coldC: 0 });
    expect(tradeWxRules(["vending"])).toBeNull();
    // No trades recorded is an exterior cleaning business.
    expect(tradeWxRules([])).toEqual({ rainMm: 3, windKmh: 40, coldC: 0 });
  });

  it("takes the strictest of each when a business runs several trades", () => {
    expect(tradeWxRules(["holiday_lighting", "car_detailing", "vending"])).toEqual({ rainMm: 1, windKmh: 35, coldC: 2 });
  });

  it("lets saved settings override each rule, switch one off, or switch all off", () => {
    expect(wxRules(["exterior_cleaning"], { rainMm: 8 })).toEqual({ rainMm: 8, windKmh: 40, coldC: 0 });
    expect(wxRules(["exterior_cleaning"], { coldC: null })).toEqual({ rainMm: 3, windKmh: 40, coldC: null });
    expect(wxRules(["exterior_cleaning"], { off: true })).toBeNull();
    expect(wxRules(["exterior_cleaning"], { rainMm: null, windKmh: null, coldC: null })).toBeNull();
    expect(wxRules(["vending"], undefined)).toBeNull();
    expect(wxRules(["vending"], { rainMm: 2 })).toEqual({ rainMm: 2, windKmh: null, coldC: null });
  });
});

describe("judge", () => {
  const rules = { rainMm: 3, windKmh: 40, coldC: 0 };
  const s = (over: Partial<WxSummary>): WxSummary => ({ mm: 0, hi: 8, lo: 4, wind: 10, sky: skyOf("cloudy"), partial: false, ...over });

  it("says probably not when rain, wind or cold passes a rule", () => {
    expect(judge(s({ mm: 12, sky: skyOf("heavyrain") }), rules)).toEqual({ level: "bad", reasons: ["Heavy rain, 12 mm"] });
    expect(judge(s({ wind: 46 }), rules)).toEqual({ level: "bad", reasons: ["Wind 46 km/h"] });
    expect(judge(s({ hi: -4, lo: -9 }), rules)).toEqual({ level: "bad", reasons: ["Only -4°"] });
    expect(judge(s({ sky: skyOf("rainandthunder"), mm: 1 }), rules).reasons).toEqual(["Thunderstorms"]);
  });

  it("flags close calls without blocking", () => {
    expect(judge(s({ mm: 2, sky: skyOf("lightrain") }), rules)).toEqual({ level: "watch", reasons: ["Light rain, 2 mm"] });
    expect(judge(s({ wind: 33 }), rules)).toEqual({ level: "watch", reasons: ["Wind 33 km/h"] });
    expect(judge(s({ mm: 12, wind: 34, sky: skyOf("rain") }), rules)).toEqual({ level: "bad", reasons: ["Rain, 12 mm", "Wind 34 km/h"] });
  });

  it("is fine with fine weather, no forecast, or no rules", () => {
    expect(judge(s({ mm: 0.3 }), rules)).toEqual({ level: "ok", reasons: [] });
    expect(judge(null, rules)).toEqual({ level: "ok", reasons: [] });
    expect(judge(s({ mm: 40 }), null)).toEqual({ level: "ok", reasons: [] });
  });
});

describe("working days", () => {
  it("uses the business's hours, or 8 to 5 on days without any", () => {
    // Mondays 8 to 5 is 12:00 to 21:00 UTC in December.
    expect(workWindow("2026-12-14", TZ, HOURS).map((t) => new Date(t).toISOString())).toEqual(["2026-12-14T12:00:00.000Z", "2026-12-14T21:00:00.000Z"]);
    const sunday = workWindow("2026-12-13", TZ, { sun: null });
    expect(sunday).toEqual([localMs("2026-12-13", DEFAULT_WORK[0], TZ), localMs("2026-12-13", DEFAULT_WORK[1], TZ)]);
    // Clocks change: 8 am in July is 11:00 UTC.
    expect(new Date(workWindow("2026-07-06", TZ, HOURS)[0]).toISOString()).toBe("2026-07-06T11:00:00.000Z");
  });

  it("gives each day of the strip a verdict", () => {
    const days = forecastDays(points, ["2026-12-11", "2026-12-12", "2026-12-15", "2026-12-18", "2026-12-21"], TZ, HOURS, wxRules(["exterior_cleaning"], undefined));
    expect(days.map((d) => d.verdict.level)).toEqual(["bad", "ok", "bad", "watch", "ok"]);
    expect(days[4].summary).toBeNull();
    expect(summaryLine(days[2].summary!)).toBe("Heavy rain · 30 mm · 32 km/h");
    expect(summaryLine(days[1].summary!)).toBe("Cloudy");
  });
});
