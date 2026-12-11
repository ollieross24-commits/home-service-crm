import { describe, expect, it } from "vitest";
import { localMs } from "@/lib/weather";
import { fillGaps, GAP_MAX_DETOUR_KM, insertionCosts, type GapCustomer, type GapRoute, type GapStop } from "@/lib/gap-fill";
import type { SlotWeather } from "@/lib/weather-plan";

const TZ = "America/Halifax";
const D1 = "2026-12-16";
const D2 = "2026-12-18";
const at = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return localMs(day, h * 60 + m, TZ);
};
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("en-CA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

// Charlottetown: two streets a few hundred metres apart; Summerside, about 55 km west; a farm about 29 km north.
const KING = { lat: 46.2382, lng: -63.1311 };
const QUEEN = { lat: 46.24, lng: -63.135 };
const SUMMERSIDE = { lat: 46.395, lng: -63.79 };
const NORTH = { lat: 46.5, lng: -63.13 };

const stop = (id: string, where: { lat: number; lng: number }, day: string, from: string, to: string): GapStop => ({ id, ...where, s: at(day, from), e: at(day, to) });
const route = (day: string, personId: string | null, stops: GapStop[], extra: Partial<GapRoute> = {}): GapRoute => ({
  day,
  personId,
  open: 8 * 60,
  close: 17 * 60,
  stops,
  busy: stops.map(({ s, e }) => ({ s, e })),
  capacity: 1,
  ...extra,
});
const due = (id: string, where: { lat: number; lng: number }, people: string[] = [], minutes = 60): GapCustomer => ({ id, ...where, minutes, people });
const sunny = (): SlotWeather => "ok";
const plan = (routes: GapRoute[], customers: GapCustomer[], more: Partial<Parameters<typeof fillGaps>[0]> = {}) =>
  fillGaps({ tz: TZ, step: 30, notBefore: 0, routes, customers, weather: sunny, ...more });

// Alex's Wednesday: King St at 9, Summerside at 1, leaving 10 to 1 free.
const alexWed = () => route(D1, "alex", [stop("king", KING, D1, "09:00", "10:00"), stop("sside", SUMMERSIDE, D1, "13:00", "14:00")]);

describe("insertionCosts", () => {
  it("costs next to nothing on the way and the whole trip off the end", () => {
    const between = { lat: (KING.lat + SUMMERSIDE.lat) / 2, lng: (KING.lng + SUMMERSIDE.lng) / 2 };
    const [before, middle, after] = insertionCosts([KING, SUMMERSIDE], between);
    expect(middle).toBeLessThan(1);
    expect(before).toBeGreaterThan(30);
    expect(after).toBeGreaterThan(30);
    expect(insertionCosts([], KING)).toEqual([0]);
  });
});

describe("fillGaps", () => {
  it("puts a due customer next door in the free time right after the nearby job, on that person's route", () => {
    const [fit] = plan([alexWed()], [due("ann", QUEEN, ["alex"])]);
    expect(fit).toMatchObject({ customerId: "ann", day: D1, personId: "alex", minutes: 60, weather: "ok" });
    expect(hhmm(fit.start)).toBe("10:00");
    expect(fit.near.id).toBe("king");
    expect(fit.near.km).toBeLessThan(1);
    expect(fit.detourKm).toBeLessThan(1.5);
  });

  it("leaves out anyone a real detour away", () => {
    expect(plan([alexWed()], [due("far", NORTH)])).toEqual([]);
    expect(GAP_MAX_DETOUR_KM).toBeGreaterThan(0);
  });

  it("never gives two neighbours the same slot: the second follows the first", () => {
    const fits = plan([alexWed()], [due("ann", QUEEN), due("bo", { lat: QUEEN.lat + 0.0005, lng: QUEEN.lng })]);
    expect(fits.map((f) => [f.customerId, hhmm(f.start)])).toEqual([
      ["ann", "10:00"],
      ["bo", "11:00"],
    ]);
  });

  it("keeps travel time free after the job before", () => {
    const [fit] = plan([alexWed()], [due("ann", QUEEN)], { buffer: 30 });
    expect(hhmm(fit.start)).toBe("10:30");
  });

  it("starts nothing before notBefore, and only inside opening hours", () => {
    const [soon] = plan([alexWed()], [due("ann", QUEEN)], { notBefore: at(D1, "11:20") });
    expect(hhmm(soon.start)).toBe("11:30");
    // Three hours just fits between the jobs; four doesn't, and after Summerside it would run past 5.
    expect(hhmm(plan([alexWed()], [due("ann", QUEEN, [], 180)])[0].start)).toBe("10:00");
    expect(plan([alexWed()], [due("ann", QUEEN, [], 240)])).toEqual([]);
  });

  it("before the day's first job, it leads straight into it", () => {
    const [fit] = plan([route(D1, "alex", [stop("king", KING, D1, "13:00", "14:00")])], [due("ann", QUEEN)]);
    expect(hhmm(fit.start)).toBe("12:00");
  });

  it("prefers the person who did the last visit when the drive is about the same", () => {
    const routes = [route(D1, "alex", [stop("a", KING, D1, "09:00", "10:00")]), route(D1, "sam", [stop("s", KING, D1, "09:00", "10:00")])];
    expect(plan(routes, [due("ann", QUEEN, ["sam"])])[0].personId).toBe("sam");
    expect(plan(routes, [due("ann", QUEEN, ["alex"])])[0].personId).toBe("alex");
  });

  it("takes the sooner day when the drive is the same", () => {
    const routes = [route(D2, "alex", [stop("fri", KING, D2, "09:00", "10:00")]), route(D1, "alex", [stop("wed", KING, D1, "09:00", "10:00")])];
    expect(plan(routes, [due("ann", QUEEN)])[0]).toMatchObject({ day: D1, near: { id: "wed" } });
  });

  it("steers round bad weather, and settles for borderline only when nothing's clear", () => {
    const wetMorning = (_: GapCustomer, s: number): SlotWeather => (s < at(D1, "11:00") ? "bad" : "ok");
    expect(hhmm(plan([alexWed()], [due("ann", QUEEN)], { weather: wetMorning })[0].start)).toBe("11:00");

    const washout = (_: GapCustomer, s: number): SlotWeather => (s < at(D2, "00:00") ? "bad" : "ok");
    const routes = [alexWed(), route(D2, "alex", [stop("fri", KING, D2, "09:00", "10:00")])];
    expect(plan(routes, [due("ann", QUEEN)], { weather: washout })[0]).toMatchObject({ day: D2, weather: "ok" });

    const grey = (): SlotWeather => "watch";
    expect(plan([alexWed()], [due("ann", QUEEN)], { weather: grey })[0]).toMatchObject({ day: D1, weather: "watch" });
    expect(plan([alexWed()], [due("ann", QUEEN)], { weather: () => "bad" })).toEqual([]);
  });

  it("counts every overlapping job against the business's capacity on unassigned routes", () => {
    // King St at opening time, and someone's job across town from 9 to 12.
    const king = stop("king", KING, D1, "08:00", "09:00");
    const elsewhere = { s: at(D1, "09:00"), e: at(D1, "12:00") };
    const one = route(D1, null, [king], { busy: [king, elsewhere], capacity: 1 });
    expect(hhmm(plan([one], [due("ann", QUEEN)])[0].start)).toBe("12:00");
    const two = route(D1, null, [king], { busy: [king, elsewhere], capacity: 2 });
    expect(hhmm(plan([two], [due("ann", QUEEN)])[0].start)).toBe("09:00");
  });

  it("doesn't change the routes it was given", () => {
    const r = alexWed();
    plan([r], [due("ann", QUEEN)]);
    expect(r.stops).toHaveLength(2);
    expect(r.busy).toHaveLength(2);
  });
});
