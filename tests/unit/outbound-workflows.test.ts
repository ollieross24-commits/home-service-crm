import { describe, expect, it } from "vitest";
import { TZDate } from "@date-fns/tz";
import { RECIPES, TRIGGERS, TRIGGER_GROUPS, after, clockText, datesFor, dayNames, depth, enter, findStep, flat, goalFor, goodTime, newStep, stepInput, triggerInput, triggerMatches, triggerProblem, waitLabel, workflowProblem, type Branching, type Step } from "@/lib/outbound-workflows";

const note = (id: string): Step => ({ id, type: "note", body: "x" });
const fork = (id: string, yes: Step[], no: Step[]): Step => ({ id, type: "if", rules: [{ field: "stage", op: "is", value: "new" }], yes, no });
//  aaaa, ifif{ yes: bbbb, deep{ yes: cccc, no: - } | no: dddd }, eeee
const steps = [note("aaaa"), fork("ifif", [note("bbbb"), fork("deep", [note("cccc")], [])], [note("dddd")]), note("eeee")];
const at = (id: string) => findStep(steps, id) as Branching;

describe("walking the steps", () => {
  it("carries on after a branch ends", () => {
    expect(after(steps, "aaaa")).toBe("ifif");
    expect(enter(steps, at("ifif"), true)).toBe("bbbb");
    expect(after(steps, "bbbb")).toBe("deep");
    expect(enter(steps, at("deep"), true)).toBe("cccc");
    expect(after(steps, "cccc")).toBe("eeee");
    expect(enter(steps, at("deep"), false)).toBe("eeee");
    expect(after(steps, "dddd")).toBe("eeee");
    expect(after(steps, "eeee")).toBeNull();
    expect(after(steps, "gone")).toBeNull();
  });
  it("counts steps and branches", () => {
    expect(flat(steps)).toHaveLength(7);
    expect(depth(steps)).toBe(3);
  });
});

describe("what starts one", () => {
  const t = (type: string, value = "") => ({ type, value, rules: [] }) as never;
  it("matches the event and what narrows it down", () => {
    expect(triggerMatches(t("tag"), "outbound.tag_added", { tag: "Hot" })).toBe(true);
    expect(triggerMatches(t("tag", "hot"), "outbound.tag_added", { tag: "Hot" })).toBe(true);
    expect(triggerMatches(t("tag", "cold"), "outbound.tag_added", { tag: "Hot" })).toBe(false);
    expect(triggerMatches(t("call", "voicemail"), "outbound.call_logged", { outcome: "no_answer" })).toBe(false);
    expect(triggerMatches(t("added", "booking"), "outbound.prospect_added", { source: "Booking page: Intro" })).toBe(true);
    expect(triggerMatches(t("added", "form"), "outbound.prospect_added", { source: "manual" })).toBe(false);
    expect(triggerMatches(t("manual"), "outbound.prospect_added", {})).toBe(false);
    expect(triggerMatches(t("detail", "trucks"), "outbound.detail_changed", { keys: ["own.city", "trucks"] })).toBe(true);
    expect(triggerMatches(t("detail", "trucks"), "outbound.detail_changed", { keys: ["own.city"] })).toBe(false);
    expect(triggerMatches(t("stopped", "sms"), "outbound.stopped", { channel: "email" })).toBe(false);
    expect(triggerMatches(t("stopped"), "outbound.stopped", { channel: "email" })).toBe(true);
  });
});

describe("skipping ahead", () => {
  const goal = (id: string, type = "booked"): Step => ({ id, type: "goal", on: { type, value: "" }, miss: "stop" }) as never;
  const list = [note("aaaa"), fork("ifif", [note("bbbb")], []), goal("g111"), note("cccc"), goal("g222"), note("dddd")];
  it("goes to the next one further down, from anywhere above it", () => {
    for (const from of ["aaaa", "ifif", "bbbb"]) expect(goalFor(list, from, "outbound.booked", {})?.id).toBe("g111");
    for (const from of ["g111", "cccc"]) expect(goalFor(list, from, "outbound.booked", {})?.id).toBe("g222");
    expect(goalFor(list, "dddd", "outbound.booked", {})).toBeNull();
    expect(goalFor(list, "gone", "outbound.booked", {})).toBeNull();
    expect(goalFor(list, null, "outbound.booked", {})).toBeNull();
    expect(goalFor(list, "aaaa", "outbound.no_show", {})).toBeNull();
  });
  it("can't be first or inside a branch", () => {
    expect(workflowProblem([goal("g111"), note("aaaa")])).toMatch(/Put a step before/);
    expect(workflowProblem([fork("ifif", [goal("g111")], [])])).toMatch(/can't be inside a branch/);
    expect(workflowProblem(list)).toBeNull();
    expect(stepInput.safeParse({ id: "g111", type: "goal", on: { type: "added", value: "" }, miss: "on" }).success).toBe(false);
  });
});

describe("checking", () => {
  it("lists every trigger in exactly one group", () => expect(TRIGGER_GROUPS.flatMap((g) => g.types).sort()).toEqual([...TRIGGERS].sort()));
  it("wants a real amount", () => {
    const pay = (what: string, amount: string) => workflowProblem([{ ...newStep("pay"), what, amount } as Step]);
    expect(pay("", "10")).toMatch(/say what it's for/);
    for (const bad of ["", "0.49", "ten", "-5"]) expect(pay("Setup", bad), bad).toMatch(/at least \$0\.50/);
    expect(pay("Setup", "9999999")).toMatch(/more than one request/);
    expect(pay("Setup", "$1,250.50")).toBeNull();
  });
  it("names the step that isn't finished", () => {
    expect(workflowProblem([])).toBe("Add at least one step");
    expect(workflowProblem([newStep("text")])).toBe("Send a text: write the text");
    expect(workflowProblem([note("aaaa"), note("aaaa")])).toMatch(/same id/);
    expect(workflowProblem([fork("a111", [fork("a222", [fork("a333", [fork("a444", [note("a555")], [])], [])], [])], [])])).toMatch(/Too many branches/);
    expect(workflowProblem(steps)).toBeNull();
  });
  it("ready-made ones are complete and valid", () => {
    for (const r of RECIPES) {
      const s = r.steps();
      expect(workflowProblem(s), r.key).toBeNull();
      expect(triggerInput.safeParse(r.trigger).success, r.key).toBe(true);
      for (const x of s) expect(stepInput.safeParse(x).success, `${r.key} ${x.type}`).toBe(true);
    }
  });
  it("says waits in plain words", () => expect([waitLabel(1440), waitLabel(120), waitLabel(15), waitLabel(1)]).toEqual(["1 day", "2 hours", "15 minutes", "1 minute"]));
});

describe("a good time", () => {
  const office = { days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" };
  const next = (iso: string, tz: string | null = "America/Halifax", s = office) => goodTime(s, tz, new Date(iso)).toISOString();
  it("goes on at once inside the hours, otherwise when they next start", () => {
    // Thursday, December 24, 2026. Halifax is four hours behind UTC.
    expect(next("2026-12-24T13:00:00Z")).toBe("2026-12-24T13:00:00.000Z");
    expect(next("2026-12-24T12:59:00Z")).toBe("2026-12-24T13:00:00.000Z");
    expect(next("2026-12-24T21:00:00Z")).toBe("2026-12-25T13:00:00.000Z");
    expect(next("2026-12-25T23:00:00Z")).toBe("2026-12-28T13:00:00.000Z");
    // The same moment is still early in Asia.
    expect(next("2026-12-24T23:30:00Z", "Asia/Tokyo")).toBe("2026-12-25T00:00:00.000Z");
  });
  it("comes round a week later on one day, and keeps its hour over a clock change", () => {
    const sundays = { days: [0], from: "10:00", to: "10:30" };
    expect(next("2026-10-25T13:30:00Z", "America/Halifax", sundays)).toBe("2026-11-01T14:00:00.000Z");
  });
  it("never waits for a time that doesn't exist", () => {
    expect(next("2026-12-24T03:00:00Z", "America/Halifax", { ...office, days: [] })).toBe("2026-12-24T03:00:00.000Z");
    expect(next("2026-12-24T13:00:00Z", "Not/AZone")).toBe("2026-12-24T14:00:00.000Z");
  });
  it("is said in plain words", () => {
    expect([dayNames([5, 1, 3, 2, 4]), dayNames([6, 0]), dayNames([1, 3]), dayNames([0, 1, 2, 3, 4, 5, 6]), dayNames([5, 6, 0])]).toEqual(["Mon to Fri", "Sat, Sun", "Mon, Wed", "Every day", "Fri to Sun"]);
    expect([clockText("09:00"), clockText("17:30"), clockText("00:00"), clockText("12:05")]).toEqual(["9 AM", "5:30 PM", "12 AM", "12:05 PM"]);
  });
});

describe("a date coming up", () => {
  const due = (y: number, m: number, d: number) => new TZDate(y, m - 1, d, "America/Halifax");
  it("finds the date from the day it's due", () => {
    expect(datesFor({ days: 0 }, due(2027, 1, 1))).toEqual({ on: "2027-01-01", monthDays: null });
    expect(datesFor({ days: -30 }, due(2026, 12, 24))).toEqual({ on: "2027-01-23", monthDays: null });
    expect(datesFor({ days: 7, yearly: true }, due(2027, 1, 3))).toEqual({ on: "2026-12-27", monthDays: ["12-27"] });
  });
  it("counts February 29 on the 28th when there is no 29th", () => {
    expect(datesFor({ yearly: true }, due(2027, 2, 28)).monthDays).toEqual(["02-28", "02-29"]);
    expect(datesFor({ yearly: true }, due(2028, 2, 28)).monthDays).toEqual(["02-28"]);
    expect(datesFor({ yearly: true }, due(2028, 2, 29)).monthDays).toEqual(["02-29"]);
  });
  it("needs to know which date, and how many days", () => {
    const t = (v: object) => triggerInput.parse({ value: "", rules: [], ...v } as never);
    expect(triggerProblem(t({ type: "date" }))).toMatch(/which date/);
    expect(triggerProblem(t({ type: "quiet", days: 0 }))).toMatch(/how many days/);
    expect(triggerProblem(t({ type: "quiet", days: 3 }))).toBeNull();
    expect(workflowProblem(steps, t({ type: "date" }))).toMatch(/which date/);
    expect(triggerInput.safeParse({ type: "quiet", days: 400 }).success).toBe(false);
  });
});
