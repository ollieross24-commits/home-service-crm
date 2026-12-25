import { describe, expect, it } from "vitest";
import { moreWords, movedAlong, nextDue, onceEach, repeatDates, repeatWords, taskRepeat } from "@/lib/repeats";

const TZ = "America/Halifax";
const iso = (d: Date[]) => d.map((x) => x.toISOString());

describe("meetings that repeat", () => {
  it("stay at the same time of day when the clocks change", () => {
    // Clocks go forward on 2027-03-14.
    expect(iso(repeatDates(new Date("2027-03-04T14:00:00Z"), { every: "week", times: 3 }, TZ))).toEqual(["2027-03-04T14:00:00.000Z", "2027-03-11T14:00:00.000Z", "2027-03-18T13:00:00.000Z"]);
    expect(iso(repeatDates(new Date("2026-12-29T14:00:00Z"), { every: "weeks2", times: 3 }, TZ))).toEqual(["2026-12-29T14:00:00.000Z", "2027-01-12T14:00:00.000Z", "2027-01-26T14:00:00.000Z"]);
    expect(iso(repeatDates(new Date("2026-12-29T14:00:00Z"), { every: "weeks4", times: 2 }, TZ))[1]).toBe("2027-01-26T14:00:00.000Z");
  });
  it("keep their weekday when they're monthly", () => {
    // The second Tuesday, over the turn of the year.
    expect(iso(repeatDates(new Date("2026-11-10T14:00:00Z"), { every: "month", times: 4 }, TZ)).map((d) => d.slice(0, 10))).toEqual(["2026-11-10", "2026-12-08", "2027-01-12", "2027-02-09"]);
    // A fifth Friday stands for the last one.
    expect(iso(repeatDates(new Date("2027-01-29T14:00:00Z"), { every: "month", times: 4 }, TZ)).map((d) => d.slice(0, 10))).toEqual(["2027-01-29", "2027-02-26", "2027-03-26", "2027-04-30"]);
  });
  it("count days where the business is, not in London", () => {
    // 9 PM on Monday the 7th in Halifax is already the 8th in UTC.
    expect(iso(repeatDates(new Date("2026-12-08T01:00:00Z"), { every: "month", times: 2 }, TZ))[1]).toBe("2027-01-05T01:00:00.000Z");
    expect(repeatWords("month", "2026-12-08T01:00:00Z", TZ)).toBe("Every month, on the first Monday");
  });
  it("say how often in words", () => {
    expect(repeatWords("month", "2027-01-29T14:00:00Z", TZ)).toBe("Every month, on the last Friday");
    expect(repeatWords("weeks2", "2027-01-29T14:00:00Z", TZ)).toBe("Every 2 weeks");
  });
  it("move along by days, to the new time of day", () => {
    const f = movedAlong(new Date("2027-03-04T14:00:00Z"), new Date("2027-03-05T19:30:00Z"), TZ);
    expect(iso([f(new Date("2027-03-11T14:00:00Z")), f(new Date("2027-03-18T13:00:00Z"))])).toEqual(["2027-03-12T19:30:00.000Z", "2027-03-19T18:30:00.000Z"]);
    const back = movedAlong(new Date("2027-01-05T14:00:00Z"), new Date("2026-12-31T14:00:00Z"), TZ);
    expect(back(new Date("2027-01-12T14:00:00Z")).toISOString()).toBe("2027-01-07T14:00:00.000Z");
  });
  it("are listed once", () => {
    const at = (d: number) => new Date(Date.UTC(2027, 0, d, 14));
    const rows = onceEach([{ id: 1, seriesId: "a", startsAt: at(4) }, { id: 2, seriesId: null, startsAt: at(5) }, { id: 3, seriesId: "a", startsAt: at(11) }, { id: 4, seriesId: "a", startsAt: at(18) }]);
    expect(rows.map((r) => [r.id, r.after])).toEqual([[1, 2], [2, 0]]);
    expect(moreWords({ repeats: "week", ...rows[0] })).toBe("Every week, 2 more after this");
    expect(moreWords({ repeats: "week", ...rows[0], after: 0 })).toBeNull();
  });
});

describe("to-dos that repeat", () => {
  const next = (due: string, every: Parameters<typeof taskRepeat>[0], now: string) => {
    const d = new Date(due);
    return nextDue(d, taskRepeat(every, d, TZ), TZ, new Date(now)).toISOString();
  };
  it("come back at the next date that's still ahead", () => {
    expect(next("2027-01-04T21:00:00Z", "week", "2027-01-04T15:00:00Z")).toBe("2027-01-11T21:00:00.000Z");
    expect(next("2027-01-04T21:00:00Z", "week", "2027-01-27T15:00:00Z")).toBe("2027-02-01T21:00:00.000Z");
    expect(next("2027-03-13T21:00:00Z", "day", "2027-03-13T22:00:00Z")).toBe("2027-03-14T20:00:00.000Z");
    expect(next("2020-01-01T21:00:00Z", "day", "2027-01-04T15:00:00Z")).toBe("2027-01-04T21:00:00.000Z");
    expect(next("2024-02-29T21:00:00Z", "year", "2027-01-04T15:00:00Z")).toBe("2027-02-28T21:00:00.000Z");
    expect(next("2026-11-30T21:00:00Z", "months3", "2026-12-01T15:00:00Z")).toBe("2027-02-28T21:00:00.000Z");
  });
  it("don't drift after a short month", () => {
    const first = new Date("2027-01-31T21:00:00Z");
    const r = taskRepeat("month", first, TZ);
    const feb = nextDue(first, r, TZ, first);
    expect(feb.toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(nextDue(feb, r, TZ, feb).toISOString().slice(0, 10)).toBe("2027-03-31");
  });
});
