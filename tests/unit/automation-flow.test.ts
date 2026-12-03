import { describe, expect, it } from "vitest";
import { advance, chain, defaultConfig, flowProblems, legacyFlow, type Flow, type Step } from "@/lib/automation-flow";

const step = (id: string, type: Step["type"], next: string | null, config?: object): Step => ({ id, type, x: 0, y: 0, next, config: (config ?? defaultConfig(type)) as never });

describe("automation flow", () => {
  it("an old automation becomes one Send message step with its channel", () => {
    const f = legacyFlow({ channel: "sms_then_email", smsTemplate: "Hi", emailSubject: "S", emailTemplate: "B" });
    expect(f.steps).toHaveLength(1);
    expect(f.steps[0].config).toEqual({ sms: { on: true, body: "Hi" }, email: { on: true, subject: "S", body: "B" }, emailIfNoText: true });
    expect(flowProblems(f)).toEqual([]);
  });

  it("follows the chain, folds Wait steps into the time until the next step, and adds the reply window", () => {
    const f: Flow = { start: "a", steps: [step("a", "send_message", "b"), step("b", "delay", "c", { minutes: 60 }), step("c", "delay", "d", { minutes: 30 }), step("d", "wait_reply", "e", { hours: 2 }), step("e", "notify_admin", null, { title: "x", body: "" })] };
    expect(chain(f).map((s) => s.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(advance(f, "b")).toMatchObject({ step: { id: "d" }, minutes: 90 + 120 });
    expect(advance(f, "e")).toMatchObject({ step: { id: "e" }, minutes: 0 });
    expect(advance(f, null)).toBeNull();
  });

  it("says what's wrong in plain words", () => {
    const loose: Flow = { start: "a", steps: [step("a", "send_message", null), step("b", "create_task", null)] };
    expect(flowProblems(loose)).toContain("One step isn't connected. Connect or delete it.");
    const loop: Flow = { start: "a", steps: [step("a", "delay", "b"), step("b", "delay", "a")] };
    expect(flowProblems(loop).join(" ")).toMatch(/loop/);
    const empty: Flow = { start: "a", steps: [step("a", "send_message", null, { sms: { on: false, body: "" }, email: { on: false, subject: "", body: "" }, emailIfNoText: false })] };
    expect(flowProblems(empty)).toContain("A Send message step has both text and email turned off.");
    expect(flowProblems({ start: null, steps: [] })).toContain("Add at least one step.");
  });
});
