import { describe, expect, it } from "vitest";
import { cadenceDays, defaultRebookDays, dueBucket, dueLabel, everyLabel, nearbyMessage, rebookMessage, rebookWords, type RebookState } from "@/lib/rebook";

describe("rebook cadence", () => {
  it("uses the median gap and ignores visits split over a few days", () => {
    expect(cadenceDays([180, 170, 400], 365)).toEqual({ days: 180, learned: true });
    expect(cadenceDays([90, 100], 365)).toEqual({ days: 95, learned: true });
    expect(cadenceDays([2, 1], 365)).toEqual({ days: 365, learned: false });
    expect(cadenceDays([], 91)).toEqual({ days: 91, learned: false });
  });

  it("keeps the cadence between two weeks and two years", () => {
    expect(cadenceDays([8], 365).days).toBe(14);
    expect(cadenceDays([2000], 365).days).toBe(730);
  });

  it("defaults by trade unless the owner picked one", () => {
    expect(defaultRebookDays(["exterior_cleaning"])).toBe(365);
    expect(defaultRebookDays(["car_detailing"])).toBe(91);
    expect(defaultRebookDays(["car_detailing", "exterior_cleaning"])).toBe(365);
    expect(defaultRebookDays(["exterior_cleaning"], 182)).toBe(182);
    expect(defaultRebookDays(["exterior_cleaning"], 3)).toBe(365);
  });

  it("groups by how far past due", () => {
    expect(dueBucket(-31)).toBeNull();
    expect(dueBucket(-30)).toBe("soon");
    expect(dueBucket(0)).toBe("due");
    expect(dueBucket(30)).toBe("due");
    expect(dueBucket(31)).toBe("overdue");
  });

  it("writes plain labels", () => {
    expect(everyLabel(14)).toBe("every 2 weeks");
    expect(everyLabel(91)).toBe("every 3 months");
    expect(everyLabel(182)).toBe("every 6 months");
    expect(everyLabel(365)).toBe("every year");
    expect(everyLabel(730)).toBe("every 2 years");
    expect(dueLabel(0)).toBe("due today");
    expect(dueLabel(1)).toBe("1 day overdue");
    expect(dueLabel(21)).toBe("3 weeks overdue");
    expect(dueLabel(-5)).toBe("due in 5 days");
    expect(dueLabel(95)).toBe("3 months overdue");
  });

  it("drafts a short message the owner can change", () => {
    expect(rebookMessage({ firstName: "Sam", business: "Ross' Washes", lastService: "Window cleaning", monthsSince: 6 })).toBe(
      "Hi Sam, it's Ross' Washes. It's been about 6 months since your window cleaning. Want me to get you on the schedule?",
    );
    expect(rebookMessage({ firstName: null, business: "Shine Co", lastService: null, monthsSince: 1 })).toBe("Hi, it's Shine Co. It's almost time for your next visit. Want me to get you on the schedule?");
  });

  it("drafts a message offering a time when a booked route passes close by", () => {
    expect(nearbyMessage({ firstName: "Ann", business: "Ross' Washes", lastService: "Window cleaning", when: "on Thursday, Dec 17", time: "1:30 PM" })).toBe(
      "Hi Ann, it's Ross' Washes. We'll be in your area on Thursday, Dec 17. Would 1:30 PM work for your next window cleaning?",
    );
    expect(nearbyMessage({ firstName: null, business: "Shine Co", lastService: null, when: "tomorrow", time: "9:00 AM" })).toBe(
      "Hi, it's Shine Co. We'll be in your area tomorrow. Would 9:00 AM work for your next visit?",
    );
  });
});

describe("the customer page's next service line", () => {
  const tz = "America/Halifax";
  const now = new Date("2026-12-11T15:00:00Z"); // 11 am in Halifax
  const base: RebookState = {
    visits: 2,
    lastAt: new Date("2026-06-02T15:00:00Z"),
    lastJobId: "job-1",
    everyDays: 182,
    learned: true,
    dueAt: new Date("2026-12-01T15:00:00Z"),
    daysPastDue: 10,
    bucket: "due",
    lost: false,
    next: null,
    onPlan: false,
    hiddenUntil: null,
    neverBack: false,
  };
  const words = (over: Partial<RebookState>) => rebookWords({ ...base, ...over }, { tz, now });

  it("says how due they are, with how often they come back and when they last did", () => {
    expect(words({})).toEqual({ label: "10 days overdue", tone: "warning", detail: "Usually every 6 months · Last visit Jun 2", action: "book" });
    expect(words({ daysPastDue: 0 }).label).toBe("Due today");
    expect(words({ daysPastDue: 95, bucket: "overdue" })).toMatchObject({ label: "3 months overdue", tone: "danger", action: "book" });
    expect(words({ daysPastDue: -21, bucket: "soon" })).toMatchObject({ label: "Due in 3 weeks", tone: "primary", action: "book" });
    expect(words({ daysPastDue: -83, bucket: null, dueAt: new Date("2027-03-04T15:00:00Z") })).toMatchObject({ label: "Next due Mar 4, 2027", tone: "neutral", action: "book" });
    expect(words({ learned: false, everyDays: 365 }).detail).toBe("Every year by default · Last visit Jun 2");
  });

  it("puts a booked visit first, in the business's time zone", () => {
    const booked = (at: string | null) => words({ next: { jobId: "job-2", at: at ? new Date(at) : null }, onPlan: true, hiddenUntil: new Date("2027-02-02T15:00:00Z") });
    expect(booked("2027-01-05T14:00:00Z")).toMatchObject({ label: "Next visit Jan 5, 2027", tone: "success", action: null });
    expect(booked("2026-12-15T14:00:00Z").label).toBe("Next visit Dec 15");
    // 11 pm on the 11th in Halifax is still today, though it's the 12th in UTC.
    expect(booked("2026-12-12T03:00:00Z").label).toBe("Next visit today");
    expect(booked("2026-12-10T14:00:00Z")).toMatchObject({ label: "Visit on Dec 10 not marked done", tone: "warning", action: "open" });
    expect(booked(null)).toMatchObject({ label: "Visit booked, no date yet", tone: "success", action: null });
  });

  it("then a plan, then being hidden from the list, then gone quiet", () => {
    expect(words({ onPlan: true, hiddenUntil: new Date("2027-02-02T15:00:00Z") })).toMatchObject({ label: "On a service plan", tone: "primary", action: null });
    expect(words({ hiddenUntil: new Date("2027-02-02T15:00:00Z") })).toMatchObject({ label: "Snoozed until Feb 2, 2027", tone: "neutral", action: "show" });
    expect(words({ hiddenUntil: new Date("2126-12-11T15:00:00Z"), neverBack: true })).toMatchObject({ label: "Not coming back", action: "show" });
    expect(words({ lost: true, bucket: "overdue", daysPastDue: 1100, lastAt: new Date("2023-06-02T15:00:00Z") })).toEqual({
      label: "No visit in over 3 years",
      tone: "neutral",
      detail: "Usually every 6 months · Last visit Jun 2, 2023",
      action: "book",
    });
  });
});
