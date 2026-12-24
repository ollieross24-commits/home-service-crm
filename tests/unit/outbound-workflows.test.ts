import { describe, expect, it } from "vitest";
import { RECIPES, after, depth, enter, findStep, flat, newStep, stepInput, triggerMatches, waitLabel, workflowProblem, type Branching, type Step } from "@/lib/outbound-workflows";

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
  });
});

describe("checking", () => {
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
      for (const x of s) expect(stepInput.safeParse(x).success, `${r.key} ${x.type}`).toBe(true);
    }
  });
  it("says waits in plain words", () => expect([waitLabel(1440), waitLabel(120), waitLabel(15), waitLabel(1)]).toEqual(["1 day", "2 hours", "15 minutes", "1 minute"]));
});
