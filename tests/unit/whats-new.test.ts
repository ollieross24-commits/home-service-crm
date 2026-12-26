import { describe, expect, it } from "vitest";
import { LATEST_WHATS_NEW_ID, WHATS_NEW } from "@/lib/whats-new";

describe("What's new list", () => {
  it("has unique ids and the newest entry first", () => {
    const ids = WHATS_NEW.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(LATEST_WHATS_NEW_ID).toBe(WHATS_NEW.find((e) => !e.aiOnly)!.id);
    const dates = WHATS_NEW.map((e) => e.date).filter((d): d is string => !!d);
    expect([...dates].sort().reverse()).toEqual(dates);
  });
  it("is filled in and uses real dates and links", () => {
    for (const e of WHATS_NEW) {
      expect(e.title.trim()).not.toBe("");
      expect(e.summary.trim()).not.toBe("");
      expect(e.items.length).toBeGreaterThan(0);
      if (e.date) expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (e.href) expect(e.href.startsWith("/")).toBe(true);
    }
  });
});
