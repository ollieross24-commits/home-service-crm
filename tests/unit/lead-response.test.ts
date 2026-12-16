import { describe, expect, it } from "vitest";
import { composeMissedText, matchMissedTemplate, voicemailExcerpt, type LeadResponseSettings } from "@/lib/lead-response";
import { parseQuoEvent } from "@/server/integrations/sms/quo";

const missed = (o: Partial<NonNullable<LeadResponseSettings["missed"]>> = {}) => ({ enabled: true, delayMinutes: 2, template: "auto", custom: "", useVoicemail: true, ...o });

describe("missed-call text choice (no AI, keywords only)", () => {
  it("matches a reply to what the caller said", () => {
    expect(matchMissedTemplate("Hi can I get a quote for my house").key).toBe("quote");
    expect(matchMissedTemplate("I need to cancel my appointment tomorrow").key).toBe("reschedule");
    expect(matchMissedTemplate("my basement is flooding, urgent").key).toBe("urgent");
    expect(matchMissedTemplate("question about my invoice").key).toBe("payment");
  });
  it("urgent wins a tie, and no voicemail means the general reply", () => {
    expect(matchMissedTemplate("urgent quote please").key).toBe("urgent");
    expect(matchMissedTemplate(null).key).toBe("general");
    expect(matchMissedTemplate("").key).toBe("general");
  });
  it("quotes the voicemail only when there is one", () => {
    const withVm = composeMissedText(missed({ template: "voicemail" }), { company: "Acme", transcript: "Hello, call me about the gutters." });
    expect(withVm.text).toContain("call me about the gutters");
    expect(withVm.template).toBe("voicemail");
    const none = composeMissedText(missed({ template: "voicemail" }), { company: "Acme", transcript: null });
    expect(none.template).toBe("general");
    expect(none.text).not.toContain("{");
  });
  it("ignores the transcript when the owner turned that off", () => {
    const r = composeMissedText(missed({ useVoicemail: false }), { company: "Acme", transcript: "I need a quote" });
    expect(r.template).toBe("general");
  });
  it("renders a custom message with variables", () => {
    const r = composeMissedText(missed({ template: "custom", custom: "Hi from {company}. Re: {voicemail}" }), { company: "Acme", transcript: "boiler" });
    expect(r.text).toBe("Hi from Acme. Re: boiler");
  });
  it("shortens long voicemails at a sentence", () => {
    const t = "I'd like a quote for the front windows. " + "Also the back ones and the gutters and the soffits and everything else you do. ".repeat(4);
    expect(voicemailExcerpt(t).length).toBeLessThanOrEqual(141);
    expect(voicemailExcerpt(t).endsWith(".")).toBe(true);
  });
});

describe("Quo call events", () => {
  const call = (type: string, o: Record<string, unknown>) => parseQuoEvent({ id: "EV1", type, data: { object: o } } as never);
  it("reads a missed incoming call", () => {
    const e = call("call.completed", { id: "AC1", direction: "incoming", status: "missed", from: "+19025550101", to: "+19025550999", createdAt: "2030-01-01T10:00:00Z" });
    expect(e).toMatchObject({ kind: "call", callId: "AC1", missed: true, direction: "incoming", from: "+19025550101" });
  });
  it("an answered call and an outgoing call are not missed", () => {
    expect(call("call.completed", { id: "AC2", direction: "incoming", status: "completed", answeredAt: "2030-01-01T10:00:05Z", from: "+19025550101", to: "+19025550999" })).toMatchObject({ kind: "call", missed: false });
    expect(call("call.completed", { id: "AC3", direction: "outgoing", status: "completed", from: "+19025550999", to: "+19025550101" })).toMatchObject({ direction: "outgoing", missed: false });
  });
  it("reads transcripts and summaries by call id, in any shape", () => {
    expect(call("call.transcript.completed", { callId: "AC1", dialogue: [{ content: "Hi" }, { content: "need a quote" }] })).toMatchObject({ kind: "call_text", callId: "AC1", transcript: "Hi need a quote" });
    expect(call("call.summary.completed", { callId: "AC1", summary: ["Wants a quote", "Front windows"] })).toMatchObject({ kind: "call_text", summary: "Wants a quote Front windows" });
  });
  it("reads the newer payload shape and AI-answered calls", () => {
    const e = call("call.completed", { id: "AC9", direction: "incoming", resolution: "completed", aiHandled: "ai-agent", context: { external: [{ phoneNumber: "+19025550101" }], workspace: [{ phoneNumber: "+19025550999" }] } });
    expect(e).toMatchObject({ kind: "call", from: "+19025550101", to: "+19025550999", ai: true, missed: false });
  });
  it("ignores what it can't read instead of throwing", () => {
    expect(call("call.completed", { direction: "incoming" }).kind).toBe("ignored");
    expect(call("call.something.else", { id: "x" }).kind).toBe("ignored");
  });
});
