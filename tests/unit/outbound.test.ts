import { describe, expect, it } from "vitest";
import { addBusinessDays, afterCall, bestHour, callStats, fillScript, inCallingWindow, readProspectRows, timezoneForRegion, MAX_ATTEMPTS } from "@/lib/outbound";
import { parseCsv } from "@/lib/csv";

const fri = new Date("2026-12-18T15:00:00Z");

describe("outbound call rules", () => {
  it("skips weekends when scheduling the next try", () => {
    expect(addBusinessDays(fri, 1).getUTCDay()).toBe(1);
    expect(addBusinessDays(fri, 2).getUTCDay()).toBe(2);
  });

  it("soft outcomes retry; a definite no ends the chase", () => {
    expect(afterCall({ outcome: "no_answer", stage: "new", attempts: 1, now: fri })).toMatchObject({ stage: "contacted", dnc: false });
    expect(afterCall({ outcome: "voicemail", stage: "contacted", attempts: 2, now: fri }).nextCallAt!.getTime()).toBe(addBusinessDays(fri, 2).getTime());
    expect(afterCall({ outcome: "not_interested", stage: "contacted", attempts: 2, now: fri })).toMatchObject({ stage: "lost", nextCallAt: null });
    expect(afterCall({ outcome: "dnc", stage: "new", attempts: 1, now: fri })).toMatchObject({ stage: "lost", dnc: true });
    expect(afterCall({ outcome: "meeting", stage: "contacted", attempts: 3, now: fri })).toMatchObject({ stage: "meeting", nextCallAt: null });
  });

  it("gives up after too many unanswered tries, but not once they're in a meeting", () => {
    expect(afterCall({ outcome: "no_answer", stage: "contacted", attempts: MAX_ATTEMPTS, now: fri }).stage).toBe("lost");
    expect(afterCall({ outcome: "no_answer", stage: "meeting", attempts: MAX_ATTEMPTS, now: fri }).stage).toBe("meeting");
  });

  it("keeps a callback at the time asked", () => {
    const at = new Date("2026-12-22T14:00:00Z");
    expect(afterCall({ outcome: "callback", stage: "new", attempts: 1, now: fri, callbackAt: at }).nextCallAt).toEqual(at);
  });

  it("only calls inside weekday office hours on their clock", () => {
    expect(inCallingWindow("America/Halifax", new Date("2026-12-16T15:00:00Z"))).toBe(true); // 11am Wed
    expect(inCallingWindow("America/Halifax", new Date("2026-12-16T02:00:00Z"))).toBe(false);
    expect(inCallingWindow("America/Halifax", new Date("2026-12-19T15:00:00Z"))).toBe(false); // Saturday
    expect(inCallingWindow(null, new Date())).toBe(true);
  });

  it("fills script names and leaves unknown ones", () => {
    expect(fillScript("Hi {{first_name}} at {{company}} {{nope}}", { first_name: "Dana", company: "Island HVAC" })).toBe("Hi Dana at Island HVAC {{nope}}");
  });

  it("reads a prospect CSV by header names, skipping rows with no business", () => {
    const t = parseCsv("Business Name,Owner,Phone Number,Province\nIsland HVAC,Dana,902-555-0142,PE\n,Nobody,9025550100,PE\n");
    const r = readProspectRows(t);
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toBe(1);
    expect(r.rows[0]).toMatchObject({ company: "Island HVAC", contactName: "Dana", region: "PE" });
    expect(readProspectRows(parseCsv("Name,Phone\n")).missing).toBeNull();
    expect(readProspectRows(parseCsv("Foo,Bar\n1,2")).missing).toMatch(/Company/);
    expect(timezoneForRegion("pe")).toBe("America/Halifax");
  });

  it("counts connects and meetings, and finds the best hour", () => {
    const calls = [
      ...Array.from({ length: 6 }, (_, i) => ({ outcome: i < 3 ? "callback" : "no_answer", localHour: 10 })),
      ...Array.from({ length: 6 }, () => ({ outcome: "no_answer", localHour: 14 })),
      { outcome: "meeting", localHour: 10 },
    ];
    const s = callStats(calls);
    expect(s.dials).toBe(13);
    expect(s.connects).toBe(4);
    expect(s.meetings).toBe(1);
    expect(bestHour(calls)?.hour).toBe(10);
    expect(bestHour(calls, 50)).toBeNull();
  });
});
