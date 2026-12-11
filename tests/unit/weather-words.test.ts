import { describe, expect, it } from "vitest";
import { skyOf, type WxView } from "@/lib/weather";
import { badWeatherPhrase, dayWords, moveNote, rainCheckText, rulesWords } from "@/lib/weather-words";

const view = (code: string, reasons: string[], o: { hi?: number; mm?: number } = {}): WxView => ({
  summary: { mm: o.mm ?? 0, hi: o.hi ?? 10, lo: (o.hi ?? 10) - 4, wind: 10, sky: skyOf(code), partial: false },
  verdict: { level: reasons.length ? "bad" : "ok", reasons },
});

describe("rulesWords", () => {
  it("lists the limits that warn, to follow 'Warns at'", () => {
    expect(rulesWords({ rainMm: 3, windKmh: 35, coldC: 0 })).toBe("3 mm of rain, 35 km/h wind, or below 0°");
    expect(rulesWords({ rainMm: 2.5, windKmh: null, coldC: -5 })).toBe("2.5 mm of rain or below -5°");
    expect(rulesWords({ rainMm: null, windKmh: 60, coldC: null })).toBe("60 km/h wind");
    expect(rulesWords({ rainMm: null, windKmh: null, coldC: null })).toBe("");
  });
});

describe("badWeatherPhrase", () => {
  it("names the main reason in words that fit 'the forecast calls for …'", () => {
    expect(badWeatherPhrase(view("heavyrain", ["Heavy rain, 9 mm"], { mm: 9 }))).toBe("heavy rain");
    expect(badWeatherPhrase(view("rainandthunder", ["Thunderstorms"]))).toBe("thunderstorms");
    expect(badWeatherPhrase(view("cloudy", ["Wind 45 km/h"]))).toBe("strong wind");
    expect(badWeatherPhrase(view("clearsky_day", ["Only -3°"], { hi: -3 }))).toBe("temperatures below freezing");
    expect(badWeatherPhrase(view("clearsky_day", ["Only 1°"], { hi: 1 }))).toBe("very cold weather");
  });
});

describe("moveNote", () => {
  const wet = { day: "2026-12-12", view: view("heavyrain", ["Heavy rain, 9 mm"], { mm: 9 }) };
  it("says why a suggested time is better", () => {
    expect(moveNote({ day: "2026-12-12", near: null, booked: 0 }, wet)).toBe("Same day, drier hours");
    expect(moveNote({ day: "2026-12-12", near: null, booked: 0 }, { ...wet, view: view("cloudy", ["Wind 45 km/h"]) })).toBe("Same day, less wind");
    expect(moveNote({ day: "2026-12-14", near: { label: "#1043 Ann Lee", km: 2.14 }, booked: 1 }, wet)).toBe("2.1 km from #1043 Ann Lee");
    expect(moveNote({ day: "2026-12-14", near: { label: "#1043 Ann Lee", km: 0.4 }, booked: 1 }, null)).toBe("Under 1 km from #1043 Ann Lee");
    expect(moveNote({ day: "2026-12-14", near: { label: "#1043 Ann Lee", km: 12.6 }, booked: 1 }, null)).toBe("13 km from #1043 Ann Lee");
    expect(moveNote({ day: "2026-12-14", near: null, booked: 3 }, null)).toBe("3 other jobs that day");
    expect(moveNote({ day: "2026-12-14", near: null, booked: 1 }, null)).toBe("1 other job that day");
    expect(moveNote({ day: "2026-12-14", near: null, booked: 0 }, null)).toBe("Nothing else booked that day");
  });
});

describe("rain-check text", () => {
  it("says today or tomorrow, else the date", () => {
    expect(dayWords("2026-12-11", "2026-12-11", "Friday, Dec 11")).toBe("today");
    expect(dayWords("2026-12-12", "2026-12-11", "Saturday, Dec 12")).toBe("tomorrow");
    expect(dayWords("2026-12-14", "2026-12-11", "Monday, Dec 14")).toBe("Monday, Dec 14");
  });

  it("offers the new time, or asks when there isn't one", () => {
    expect(rainCheckText({ firstName: "Rhoda", business: "Ross' Washes", bookedDay: "tomorrow", weather: "heavy rain", newTime: "Monday, Dec 14 at 9:00 AM" })).toBe(
      "Hi Rhoda, it's Ross' Washes. The forecast for tomorrow calls for heavy rain, so we'd like to move your visit. Would Monday, Dec 14 at 9:00 AM work instead?",
    );
    expect(rainCheckText({ firstName: null, business: "", bookedDay: "today", weather: "strong wind", newTime: null })).toBe(
      "Hi. The forecast for today calls for strong wind, so we'd like to move your visit. What day works best for you instead?",
    );
  });
});
