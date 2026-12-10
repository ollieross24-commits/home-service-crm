import { describe, expect, it } from "vitest";
import { cadenceDays, defaultRebookDays, dueBucket, dueLabel, everyLabel, rebookMessage } from "@/lib/rebook";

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
});
