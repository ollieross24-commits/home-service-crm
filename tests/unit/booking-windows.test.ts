import { describe, expect, it } from "vitest";
import { bookingMessage, dayAvailability, pickWindows, windowLabel, windowSentence } from "@/lib/booking-windows";

const H = 3600_000;
const at = (h: number) => Date.UTC(2026, 11, 15, h);

describe("pickWindows near booked jobs", () => {
  it("offers the windows closest in time to the nearby job, never overlapping", () => {
    const W = 2 * H;
    // The job at 12 has its own window taken, so those beside it come first.
    const starts = [8, 10, 14, 16].map((h) => at(h));
    expect(pickWindows(starts, 2, W, [at(12)])).toEqual([at(10), at(14)]);
    expect(pickWindows(starts, 1, W, [at(16)])).toEqual([at(16)]);
    // Same answer each time, whatever order the times came in.
    expect(pickWindows([...starts].reverse(), 2, W, [at(12)])).toEqual([at(10), at(14)]);
  });
});

describe("pickWindows", () => {
  const W = 2 * H;
  it("shows at most the cap, spread across the day", () => {
    expect(pickWindows([at(8), at(10), at(12), at(14)], 2, W)).toEqual([at(8), at(14)]);
    expect(pickWindows([at(8), at(10), at(12), at(14)], 1, W)).toEqual([at(8)]);
    expect(pickWindows([at(8), at(10), at(12), at(14)], 3, W)).toEqual([at(8), at(12), at(14)]);
  });
  it("shows what's left when fewer are open than the cap", () => {
    expect(pickWindows([at(12)], 2, W)).toEqual([at(12)]);
    expect(pickWindows([], 2, W)).toEqual([]);
    expect(pickWindows([at(8), at(10)], 5, W)).toEqual([at(8), at(10)]);
  });
  it("gives the same picks every time and never overlaps", () => {
    const open = [at(9), at(10), at(11), at(13), at(14)];
    const a = pickWindows(open, 3, W);
    expect(pickWindows([...open].reverse(), 3, W)).toEqual(a);
    for (let i = 1; i < a.length; i++) expect(a[i] - a[i - 1]).toBeGreaterThanOrEqual(W);
  });
  it("shows nothing when the cap is zero", () => {
    expect(pickWindows([at(8)], 0, W)).toEqual([]);
  });
});

describe("wording", () => {
  const tz = "UTC";
  it("labels a window, with one AM or PM when it doesn't cross noon", () => {
    expect(windowLabel(new Date(at(9)), 120, tz)).toBe("9:00 – 11:00 AM");
    expect(windowLabel(new Date(at(11)), 120, tz)).toBe("11:00 AM – 1:00 PM");
    expect(windowLabel(new Date(at(13)), 90, tz)).toBe("1:00 – 2:30 PM");
  });
  it("puts the window in a sentence", () => {
    expect(windowSentence(new Date(at(9)), 120, tz)).toBe("Tuesday, December 15, between 9:00 and 11:00 AM");
  });
  it("says how open a day is without giving the calendar away", () => {
    expect(dayAvailability({ date: "2026-12-15", state: "open", slots: ["a", "b"] })).toBe("2 times");
    expect(dayAvailability({ date: "2026-12-15", state: "open", slots: ["a"] })).toBe("1 time left");
    expect(dayAvailability({ date: "2026-12-15", state: "full", slots: [] })).toBe("Fully booked");
  });
  it("drafts messages for the owner to send themselves", () => {
    const w = { first: "Jane", company: "Ross' Washes", when: "Tuesday, December 15, between 9:00 and 11:00 AM" };
    expect(bookingMessage("confirmed", w)).toContain("You're confirmed for Tuesday");
    expect(bookingMessage("declined", w)).toContain("When else are you free?");
    expect(bookingMessage("checking", { ...w, first: "" })).toMatch(/^Hi there,/);
  });
});
