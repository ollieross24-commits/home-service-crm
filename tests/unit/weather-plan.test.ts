import { describe, expect, it } from "vitest";
import { localMs } from "@/lib/weather";
import { firstFreeStart, insertionKm, planMoves, type PlanJob, type SlotWeather } from "@/lib/weather-plan";

const TZ = "America/Halifax";
const at = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return localMs(day, h * 60 + m, TZ);
};
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("en-CA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

// Charlottetown: two streets a few hundred metres apart, and Summerside, about 55 km west.
const KING = { lat: 46.2382, lng: -63.1311 };
const QUEEN = { lat: 46.2400, lng: -63.1350 };
const SUMMERSIDE = { lat: 46.395, lng: -63.79 };

describe("insertionKm", () => {
  it("is null for an empty day", () => {
    expect(insertionKm([], KING)).toBeNull();
  });

  it("finds the cheapest place in the route", () => {
    const between = { lat: (KING.lat + SUMMERSIDE.lat) / 2, lng: (KING.lng + SUMMERSIDE.lng) / 2 };
    // On the way: barely any extra driving. Off the end of the route: the whole trip out.
    expect(insertionKm([KING, SUMMERSIDE], between)!).toBeLessThan(1);
    expect(insertionKm([KING], SUMMERSIDE)!).toBeGreaterThan(60);
  });
});

describe("firstFreeStart", () => {
  const base = { day: "2026-12-16", tz: TZ, open: 480, close: 1020, step: 30, duration: 60, busy: [], capacity: 1, notBefore: 0 };

  it("keeps the usual time when it's free", () => {
    expect(hhmm(firstFreeStart({ ...base, prefer: 600 })!)).toBe("10:00");
  });

  it("otherwise takes the first free slot on the booking grid", () => {
    const busy = [{ s: at("2026-12-16", "08:00"), e: at("2026-12-16", "09:30") }];
    expect(hhmm(firstFreeStart({ ...base, busy, prefer: 480 })!)).toBe("09:30");
    // A 9:15 start isn't on the half-hour grid, so it can't be kept.
    expect(hhmm(firstFreeStart({ ...base, busy, prefer: 555 })!)).toBe("09:30");
  });

  it("leaves room for travel between jobs", () => {
    const busy = [{ s: at("2026-12-16", "08:00"), e: at("2026-12-16", "09:30") }];
    expect(hhmm(firstFreeStart({ ...base, busy, buffer: 15 })!)).toBe("10:00");
  });

  it("lets several jobs run at once when the business has the crews", () => {
    const busy = [{ s: at("2026-12-16", "08:00"), e: at("2026-12-16", "17:00") }];
    expect(firstFreeStart({ ...base, busy })).toBeNull();
    expect(hhmm(firstFreeStart({ ...base, busy, capacity: 2 })!)).toBe("08:00");
  });

  it("skips times already gone and times the weather rules out", () => {
    expect(hhmm(firstFreeStart({ ...base, notBefore: at("2026-12-16", "13:10") })!)).toBe("13:30");
    expect(hhmm(firstFreeStart({ ...base, accept: (s) => s >= at("2026-12-16", "12:00") })!)).toBe("12:00");
    expect(firstFreeStart({ ...base, accept: () => false })).toBeNull();
  });
});

describe("planMoves", () => {
  const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"].map((day) => ({ day, open: 480, close: 1020 }));
  const job = (id: string, day: string, start: string, where: { lat: number; lng: number } | null, assigneeIds: string[] = ["u1"]): PlanJob => ({
    id,
    startsAt: at(day, start),
    endsAt: at(day, start) + 3600_000,
    lat: where?.lat ?? null,
    lng: where?.lng ?? null,
    assigneeIds,
  });
  // The storm is on the 15th.
  const weather = (_j: PlanJob, s: number): SlotWeather => (s >= at("2026-12-15", "00:00") && s < at("2026-12-16", "00:00") ? "bad" : "ok");
  const plan = (jobs: PlanJob[], move: string[], over: Partial<Parameters<typeof planMoves>[0]> = {}) =>
    planMoves({ tz: TZ, days, step: 30, capacity: 1, notBefore: at("2026-12-14", "07:00"), jobs, move, weather, ...over });

  it("moves a rained-out job to a dry day whose route already passes nearby", () => {
    const jobs = [job("summerside", "2026-12-14", "09:00", SUMMERSIDE), job("queen", "2026-12-16", "09:00", QUEEN), job("king", "2026-12-15", "09:00", KING)];
    const [best, ...rest] = plan(jobs, ["king"]).get("king")!;
    expect(best.day).toBe("2026-12-16");
    expect(hhmm(best.start)).toBe("08:00"); // 9:00 is taken by the Queen Street job
    expect(best.weather).toBe("ok");
    expect(best.near?.id).toBe("queen");
    expect(best.near!.km).toBeLessThan(1);
    expect(best.booked).toBe(1);
    // Then the empty day after, and last the day a long drive away.
    expect(rest.map((c) => c.day)).toEqual(["2026-12-17", "2026-12-14"]);
    expect(rest[1].detourKm!).toBeGreaterThan(60);
  });

  it("plans jobs one after another so they never collide", () => {
    const jobs = [job("queen", "2026-12-16", "09:00", QUEEN), job("king", "2026-12-15", "09:00", KING), job("king2", "2026-12-15", "11:00", KING)];
    const moves = plan(jobs, ["king", "king2"]);
    expect(hhmm(moves.get("king")![0].start)).toBe("08:00");
    expect(moves.get("king2")![0].day).toBe("2026-12-16");
    expect(hhmm(moves.get("king2")![0].start)).toBe("11:00");
  });

  it("doesn't route a job past one that's about to move off a wet morning", () => {
    // The 16th is wet until noon. Queen Street's 9:00 job there is waiting to move too, so it's no route to join.
    const wetMorning = (_j: PlanJob, s: number): SlotWeather => (s < at("2026-12-16", "12:00") ? "bad" : "ok");
    const jobs = [job("king", "2026-12-15", "09:00", KING), job("queen", "2026-12-16", "09:00", QUEEN)];
    const moves = plan(jobs, ["king", "queen"], { days: [{ day: "2026-12-16", open: 480, close: 1020 }], weather: wetMorning });
    const king = moves.get("king")![0];
    expect(hhmm(king.start)).toBe("12:00");
    expect(king.near).toBeNull();
    expect(king.booked).toBe(0);
    // Once King Street has its new time, Queen Street can follow it.
    const queen = moves.get("queen")![0];
    expect(hhmm(queen.start)).toBe("13:00");
    expect(queen.near?.id).toBe("king");
  });

  it("only counts the same people's jobs as clashes", () => {
    const jobs = [job("other-crew", "2026-12-16", "09:00", QUEEN, ["u2"]), job("king", "2026-12-15", "09:00", KING, ["u1"])];
    const best = plan(jobs, ["king"]).get("king")![0];
    // Someone else's 9:00 job doesn't block the slot or count as this crew's route.
    expect(best.day).toBe("2026-12-16");
    expect(hhmm(best.start)).toBe("09:00");
    expect(best.near).toBeNull();
    expect(best.booked).toBe(0);
  });

  it("can keep a job on its day at a drier time", () => {
    const morningRain = (_j: PlanJob, s: number): SlotWeather => (s < at("2026-12-15", "12:00") ? "bad" : "ok");
    const moves = plan([job("king", "2026-12-15", "09:00", KING)], ["king"], { days: [{ day: "2026-12-15", open: 480, close: 1020 }], weather: morningRain });
    const best = moves.get("king")![0];
    expect(best.day).toBe("2026-12-15");
    expect(hhmm(best.start)).toBe("12:00");
  });

  it("settles for a borderline slot only when nothing better is open", () => {
    const watch = (_j: PlanJob, s: number): SlotWeather => (s < at("2026-12-16", "00:00") ? "bad" : "watch");
    const best = plan([job("king", "2026-12-15", "09:00", KING)], ["king"], { weather: watch }).get("king")![0];
    expect(best.weather).toBe("watch");
  });

  it("returns no choices when every day is wet or full", () => {
    const moves = plan([job("king", "2026-12-15", "09:00", KING)], ["king"], { weather: () => "bad" });
    expect(moves.get("king")).toEqual([]);
  });
});
