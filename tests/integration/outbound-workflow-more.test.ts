import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { conversations, courseMembers, courses, domainEvents, messages, organizations, outboundBookings, outboundMessages, outboundPayRequests, outboundProposals, outboundProspects, outboundWorkflowRuns } from "@/server/db/schema";
import {
  addNote, addProspect, addProspectTask, addToWorkflow, advanceRun, askToPay, copyWorkflow, createDeal, finishProspectTask, messageProspect, onWorkflowEvent, processDueMessages, processDueRuns, publicProposal, saveCustom, saveField, saveProposal, saveProposalTemplate, saveWorkflow, sendProposal, setConsent, setTags, switchWorkflow, updateProspect,
} from "@/server/domain/outbound";
import { saveCourse, setCourseLive } from "@/server/domain/courses";
import { finishLesson } from "@/server/domain/courses/learn";
import { handleSmsEvent } from "@/server/domain/inbox";
import { stopEmails, stopUrl } from "@/server/domain/outbound/messages";
import { processEvents } from "@/server/events/processor";
import { newLesson, newSection } from "@/lib/courses";
import { newItem, type ProposalBody } from "@/lib/proposals";
import { newStep, type Step, type StepOf, type StepType, type Trigger } from "@/lib/outbound-workflows";
import { createAgency } from "../support/agency";
import { addMember } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

const step = <K extends StepType>(type: K, v: Partial<StepOf[K]> = {}): Step => ({ ...newStep(type), ...v }) as Step;
const day = (n: number) => new Date(Date.now() + n * 86_400_000 + 1000);
const db = systemDb();

async function setup() {
  const a = await createAgency(`Agency ${rnd()}`);
  await db.update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const add = async (v: Record<string, unknown> = {}) => {
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", phone: `902${rnd()}`, email: `p${rnd()}@x.test`, contactName: "Dana Smith", ...v } as never);
    await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  const make = async (trigger: Partial<Trigger>, steps: Step[], more: { again?: boolean; stopOnReply?: boolean; stopOnBooked?: boolean; off?: boolean } = {}) => {
    const { id } = await saveWorkflow.orThrow(a.actor, { name: "Follow up", trigger: { type: "manual", value: "", rules: [], ...trigger }, steps, again: !!more.again, stopOnReply: more.stopOnReply ?? true, stopOnBooked: more.stopOnBooked ?? true });
    if (!more.off) await switchWorkflow.orThrow(a.actor, { id, on: true });
    return id;
  };
  /** Puts them in by hand and does what can be done now. */
  const go = async (workflowId: string, ...ids: string[]) => {
    await addToWorkflow.orThrow(a.actor, { workflowId, target: { ids } });
    await processDueRuns();
    await processDueMessages();
  };
  return { ...a, add, make, go };
}
type S = Awaited<ReturnType<typeof setup>>;
const runs = (workflowId: string) => db.select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, workflowId));
const words = async (workflowId: string) => (await runs(workflowId)).flatMap((r) => r.log.map((l) => l.text));
const who = async (id: string) => (await db.select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const book = (s: S, prospectId: string, minutes: number, status = "booked") =>
  db.insert(outboundBookings).values({ organizationId: s.organizationId, prospectId, title: "Intro call", hostId: s.actor.userId, startsAt: new Date(Date.now() + minutes * 60_000), endsAt: new Date(Date.now() + (minutes + 30) * 60_000), status, name: "Dana", slot: crypto.randomUUID() } as never).returning({ id: outboundBookings.id });
const event = (s: S, type: string, prospectId: string, payload: object = {}) => onWorkflowEvent({ id: crypto.randomUUID(), organizationId: s.organizationId, type, entityType: "outbound_prospect", entityId: prospectId, payload, actorUserId: null, occurredAt: new Date() });

const body: ProposalBody = { sections: [{ id: "sect1", heading: "Hello {{first_name}}", text: "A website for {{company}}." }], items: [{ ...newItem(false), name: "Website", cents: 150000 }, { ...newItem(true), name: "Care", cents: 9900 }], taxBps: 0, taxName: "", months: 0, terms: "" };
async function template(s: S, b: ProposalBody = body, title = "Website for {{company}}") {
  await saveProposalTemplate.orThrow(s.actor, { name: title, title, body: b });
  const { listProposalTemplates } = await import("@/server/domain/outbound");
  return (await listProposalTemplates(s.actor)).find((t) => t.name === title)!.id;
}

describe("skipping ahead", () => {
  const steps = () => [step("wait", { minutes: 1440 }), step("email", { subject: "Still there?", body: "Hi" }), step("wait", { minutes: 1440 }), step("goal"), step("note", { body: "Prepare" })];

  it("jumps as soon as it happens, also from inside a branch, and cancels what was waiting to go out", async () => {
    const s = await setup();
    const [p, q] = [await s.add(), await s.add()];
    const w = await s.make({}, [step("if", { rules: [{ field: "company", op: "is", value: "Island HVAC" }], yes: [step("wait", { minutes: 1440 }), step("tag", { add: "chased" })], no: [step("stop")] } as never), ...steps()], { stopOnBooked: false });
    await s.go(w, p, q);
    const run = (await runs(w)).find((r) => r.prospectId === p)!;
    await db.insert(outboundMessages).values({ organizationId: s.organizationId, prospectId: p, channel: "email", source: "workflow", subject: "x", body: "x", runId: run.id, sendAt: day(3), status: "scheduled" });
    await event(s, "outbound.booked", p);
    const now = await runs(w);
    expect(now.find((r) => r.prospectId === p)).toMatchObject({ status: "done" });
    expect(now.find((r) => r.prospectId === p)!.log.map((l) => l.text)).toEqual(["Checked: yes", "Skipped ahead: They book a meeting", "Note added"]);
    expect(now.find((r) => r.prospectId === q)).toMatchObject({ status: "active", waiting: true });
    expect((await db.select().from(outboundMessages).where(eq(outboundMessages.runId, run.id)))[0]).toMatchObject({ status: "canceled" });
    expect((await who(p)).tags).toEqual([]);
  });

  it("wins from stopping when they book, moves nobody who's past it, and stops or carries on without it", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, steps());
    await s.go(w, p);
    await event(s, "outbound.booked", p);
    expect((await runs(w))[0]).toMatchObject({ status: "done", detail: null });

    const past = await s.make({}, [step("note", { body: "a" }), step("goal", { miss: "on" }), step("wait", { minutes: 60 }), step("note", { body: "b" })], { stopOnBooked: false });
    await s.go(past, p);
    await event(s, "outbound.booked", p);
    expect((await runs(past))[0]).toMatchObject({ status: "active", waiting: true });

    const end = await s.make({}, [step("note", { body: "a" }), step("goal"), step("tag", { add: "never" })]);
    await s.go(end, p);
    expect((await runs(end))[0]).toMatchObject({ status: "done", detail: "Got to the end without: They book a meeting" });
    expect((await who(p)).tags).toEqual([]);
  });

  it("skips past a wait for the same thing, so nobody who did it is told they didn't", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, [step("until", { on: { type: "booked", value: "" }, yes: [step("tag", { add: "waited" })], no: [] } as never), step("goal"), step("tag", { add: "booked" })], { stopOnBooked: false });
    await s.go(w, p);
    expect((await runs(w))[0]).toMatchObject({ status: "active", waiting: true });
    await event(s, "outbound.booked", p);
    expect((await runs(w))[0]).toMatchObject({ status: "done", detail: null });
    expect((await who(p)).tags).toEqual(["booked"]);
  });

  it("a reply can be what they skip ahead for, and people whose turn hasn't come skip too", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, [step("email", { subject: "One", body: "Hi" }), step("goal", { on: { type: "replied", value: "" } }), step("tag", { add: "answered" })]);
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p, await s.add()] } });
    await event(s, "outbound.replied", p);
    expect((await runs(w)).find((r) => r.prospectId === p)).toMatchObject({ status: "done" });
    expect((await who(p)).tags).toEqual(["answered"]);
    expect(mail.sent).toHaveLength(0);
  });
});

describe("new steps", () => {
  it("makes a proposal from a template and sends the link, once", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, [step("proposal", { templateId: await template(s), days: 14 }), step("email", { subject: "Your proposal", body: "Hi {{first_name}}, here it is: {{proposal_link}}" })], { again: true });
    await s.go(w, p);
    const [made] = await db.select().from(outboundProposals).where(eq(outboundProposals.prospectId, p));
    expect(made).toMatchObject({ status: "sent", title: "Website for Island HVAC", ownerId: s.actor.userId });
    expect(made.body.sections[0].heading).toBe("Hello Dana");
    expect(made.validUntil).toMatch(/^\d{4}-\d\d-\d\d$/);
    const url = /https?:\/\/\S+\/p\/proposal\/\S+/.exec(mail.sent[0].text)![0];
    expect(await publicProposal(url.split("/").pop()!)).toMatchObject({ status: "sent", company: "Island HVAC" });
    expect((await who(p)).stage).toBe("proposal");
    await processEvents();
    expect((await db.select().from(domainEvents).where(and(eq(domainEvents.organizationId, s.organizationId), eq(domainEvents.type, "outbound.proposal_sent"))))).toHaveLength(1);
    // Again: they still have the first one.
    await s.go(w, p);
    expect(await db.select().from(outboundProposals).where(eq(outboundProposals.prospectId, p))).toHaveLength(1);
    expect(mail.sent).toHaveLength(2);
  });

  it("makes no proposal with something left to fill in, and then the message with its link stays home", async () => {
    const s = await setup();
    const p = await s.add({ city: "" });
    const w = await s.make({}, [step("proposal", { templateId: await template(s, { ...body, terms: "Work happens in {{city}}." }, "Local") }), step("email", { subject: "Your proposal", body: "{{proposal_link}}" })]);
    await s.go(w, p);
    expect(await words(w)).toContain("Make a proposal: skipped. Fill in {{city}}.");
    expect(await db.select().from(outboundProposals).where(eq(outboundProposals.prospectId, p))).toHaveLength(0);
    expect(mail.sent).toHaveLength(0);
  });

  it("keeps a proposal link away from an address nobody has confirmed", async () => {
    const s = await setup();
    const p = await s.add();
    const { id } = await saveProposal.orThrow(s.actor, { prospectId: p, title: "Offer", body: { ...body, sections: [] }, validUntil: null });
    await sendProposal(s.actor, { id, message: null });
    await db.update(outboundProspects).set({ unchecked: ["email"] }).where(eq(outboundProspects.id, p));
    const send = () => messageProspect(s.actor, { prospectId: p, channel: "email", subject: "Hi", body: "{{proposal_link}}" } as never);
    await expect(send()).rejects.toThrow(/nobody has said it's theirs/);
    const w = await s.make({}, [step("email", { subject: "Offer", body: "{{proposal_link}}" })]);
    await s.go(w, p);
    expect(mail.sent).toHaveLength(0);
    await db.update(outboundProspects).set({ unchecked: [] }).where(eq(outboundProspects.id, p));
    await send();
    expect(mail.sent[0].text).toContain("/p/proposal/");
  });

  it("asks for a payment once, and only somebody who may take payments can set that up", async () => {
    const s = await setup();
    const p = await s.add();
    const ask = step("pay", { what: "Setup fee", amount: "250", taxable: false });
    const w = await s.make({}, [ask, step("email", { subject: "Setup", body: "Pay here: {{payment_link}}" })], { again: true });
    await s.go(w, p);
    await s.go(w, p);
    const asked = await db.select().from(outboundPayRequests).where(eq(outboundPayRequests.prospectId, p));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ what: "Setup fee", amountCents: 25000, totalCents: 25000, status: "open" });
    expect(asked[0].sentAt).not.toBeNull();
    expect(mail.sent.every((m) => m.text.includes("/p/pay/"))).toBe(true);
    expect(await words(w)).toContain("Not asked again. They still have a request for Setup fee");

    const { actor } = await addMember(s.actor, "sales", "Rep");
    const rep = { ...actor, permissions: actor.permissions.filter((x) => x !== "payments.collect") };
    const save = (steps: Step[], id?: string) => saveWorkflow.orThrow(rep, { id, name: "Mine", trigger: { type: "manual", value: "", rules: [] }, steps, again: false, stopOnReply: true, stopOnBooked: true });
    await expect(askToPay.orThrow(rep, { prospectId: p, what: "x fee", amount: "5", taxable: false })).rejects.toThrow(/take payments/);
    await expect(save([ask])).rejects.toThrow(/take payments/);
    // What's already there can stay, but the amount can't change, and a copy can't be switched on.
    await save([ask, step("note", { body: "Added" })], w);
    await expect(save([{ ...ask, amount: "2500" } as Step], w)).rejects.toThrow(/take payments/);
    const { id: copy } = await copyWorkflow.orThrow(rep, { id: w });
    await expect(switchWorkflow.orThrow(rep, { id: copy, on: true })).rejects.toThrow(/take payments/);
  });

  it("gives a place in a course and ends it, and their progress stays", async () => {
    const s = await setup();
    const p = await s.add();
    const { id: courseId } = await saveCourse.orThrow(s.actor, { title: "Onboarding", summary: "", coverId: "", open: false, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", sections: [{ ...newSection("Start"), lessons: [{ ...newLesson("One"), id: "aaaa", body: "Words" }, { ...newLesson("Two"), id: "bbbb", body: "Words" }] }] } as never);
    await setCourseLive.orThrow(s.actor, { id: courseId, live: true });
    const give = await s.make({}, [step("course", { courseId })], { again: true });
    const end = await s.make({}, [step("course", { courseId, leave: true })], { again: true });
    const lessonDone = await s.make({ type: "lesson", value: courseId }, [step("tag", { add: "learning" })]);
    await s.go(end, p);
    await s.go(give, p);
    await s.go(give, p);
    const place = async () => (await db.select().from(courseMembers).where(eq(courseMembers.courseId, courseId)))[0];
    const { learnToken } = await import("@/server/domain/courses");
    await finishLesson(learnToken(await place()), "aaaa");
    await finishLesson(learnToken(await place()), "aaaa");
    await processEvents();
    expect(await runs(lessonDone)).toHaveLength(1);
    expect((await who(p)).tags).toEqual(["learning"]);
    await s.go(end, p);
    expect((await place()).endedAt).not.toBeNull();
    await s.go(give, p);
    expect((await place()).endedAt).toBeNull();
    expect((await words(give)).sort()).toEqual(["Given a place in Onboarding", "Given a place in Onboarding", "Had a place in Onboarding already"]);
    expect((await words(end)).sort()).toEqual(["Had no place in Onboarding", "Their place in Onboarding ended"]);
  });

  it("a place somebody was given doesn't go to an address only a visitor typed", async () => {
    const s = await setup();
    const p = await s.add();
    const { id: courseId } = await saveCourse.orThrow(s.actor, { title: "Paid course", summary: "", coverId: "", open: false, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", sections: [{ ...newSection("Start"), lessons: [{ ...newLesson("One"), id: "aaaa", body: "Words" }] }] } as never);
    await setCourseLive.orThrow(s.actor, { id: courseId, live: true });
    const [{ key }] = await db.select({ key: courses.key }).from(courses).where(eq(courses.id, courseId));
    await db.update(outboundProspects).set({ unchecked: ["email"] }).where(eq(outboundProspects.id, p));
    const w = await s.make({}, [step("course", { courseId }), step("email", { subject: "Your course", body: `{{course.${key}}}` })], { again: true });
    await s.go(w, p);
    const places = () => db.select().from(courseMembers).where(eq(courseMembers.courseId, courseId));
    expect(await places()).toMatchObject([{ prospectId: p, email: null }]);
    expect(mail.sent).toHaveLength(0);
    await db.update(outboundProspects).set({ unchecked: [] }).where(eq(outboundProspects.id, p));
    await s.go(w, p);
    expect(mail.sent[0].text).toContain("/learn/c/");
    expect(await places()).toHaveLength(1);
  });

  it("stops messages for good, marks the last meeting, and takes them off their owner", async () => {
    const s = await setup();
    const p = await s.add();
    await createDeal.orThrow(s.actor, { prospectId: p, name: "Site", pipelineId: null, stageId: null } as never);
    await book(s, p, 60);
    const [older] = await book(s, p, -2000);
    const [last] = await book(s, p, -60);
    const missed = await s.make({ type: "no_show" }, [step("tag", { add: "missed" })]);
    const w = await s.make({}, [step("meeting", { status: "no_show" }), step("unown"), step("dnd", { channel: "email" }), step("email", { subject: "No", body: "No" })]);
    await s.go(w, p);
    await processEvents();
    expect(await words(w)).toEqual(["Intro call marked as missed", "Taken off their owner", "Emails to them are stopped", expect.stringContaining("Asked not to be emailed")]);
    expect(await who(p)).toMatchObject({ ownerId: null, dndEmail: true, dndSms: false, tags: ["missed"] });
    expect(mail.sent).toHaveLength(0);
    expect(await runs(missed)).toHaveLength(1);
    const status = async (id: string) => (await db.select().from(outboundBookings).where(eq(outboundBookings.id, id)))[0].status;
    expect([await status(last.id), await status(older.id)]).toEqual(["no_show", "booked"]);
  });

  it("never points at another business's template or course", async () => {
    const [s, o] = [await setup(), await setup()];
    await expect(s.make({}, [step("proposal", { templateId: await template(o) })])).rejects.toThrow(/not found/i);
    await expect(s.make({}, [step("course", { courseId: crypto.randomUUID() })])).rejects.toThrow(/not found/i);
  });
});

describe("new ways to start", () => {
  it("a detail that really changes, by hand, by a form or by a workflow", async () => {
    const s = await setup();
    await saveField.orThrow(s.actor, { label: "Trucks", type: "number", options: [] } as never);
    const p = await s.add({ city: "Halifax", niche: "HVAC" });
    await processEvents();
    const trucks = await s.make({ type: "detail", value: "trucks" }, [step("tag", { add: "trucks" })], { again: true });
    const city = await s.make({ type: "detail", value: "own.city" }, [step("tag", { add: "moved" })], { again: true });
    const save = async (v: object) => {
      const x = await who(p);
      await updateProspect.orThrow(s.actor, { id: p, company: x.company, contactName: x.contactName, phone: x.phone, email: x.email, city: x.city, niche: x.niche, listId: null, ...v } as never);
      await processEvents();
    };
    await save({ company: "Island Heating" });
    expect([await runs(trucks), await runs(city)].flat()).toHaveLength(0);
    await save({ city: "Moncton" });
    expect(await runs(city)).toHaveLength(1);
    await saveCustom.orThrow(s.actor, { id: p, values: { trucks: "4" } });
    await saveCustom.orThrow(s.actor, { id: p, values: { trucks: "4" } });
    await processEvents();
    expect(await runs(trucks)).toHaveLength(1);
    const by = await s.make({}, [step("field", { key: "trucks", value: "9" }), step("field", { key: "trucks", value: "9" })]);
    await s.go(by, p);
    await processEvents();
    expect(await runs(trucks)).toHaveLength(2);
    expect(await runs(city)).toHaveLength(1);
  });

  it("notes and to-dos by people, and any to-do that's checked off", async () => {
    const s = await setup();
    const p = await s.add();
    const [note, added, done] = [await s.make({ type: "note" }, [step("note", { body: "Seen" })], { again: true }), await s.make({ type: "todo_added" }, [step("todo", { title: "Another", hours: 1 })], { again: true }), await s.make({ type: "todo_done" }, [step("tag", { add: "done" })], { again: true })];
    await addNote.orThrow(s.actor, { prospectId: p, body: "Wants a call" });
    const { id } = await addProspectTask.orThrow(s.actor, { prospectId: p, title: "Call", dueAt: null, assigneeId: null });
    await processEvents();
    await processEvents();
    // What a workflow adds itself never starts these, so they can't go round.
    expect([(await runs(note)).length, (await runs(added)).length, (await runs(done)).length]).toEqual([1, 1, 0]);
    await finishProspectTask.orThrow(s.actor, { id, done: true });
    await finishProspectTask.orThrow(s.actor, { id, done: true });
    await processEvents();
    expect(await runs(done)).toHaveLength(1);
  });

  it("stopping emails with the link or on their record, once each", async () => {
    const s = await setup();
    const [p, q] = [await s.add(), await s.add()];
    const w = await s.make({ type: "stopped", value: "email" }, [step("note", { body: "Call instead" })], { again: true });
    const link = stopUrl(s.organizationId, (await who(p)).email!).split("/").pop()!;
    await stopEmails(link);
    await stopEmails(link);
    const off = { id: q, basis: "express", note: "Said yes", at: "2026-12-01" } as const;
    await setConsent.orThrow(s.actor, { ...off, dndEmail: false, dndSms: true });
    await setConsent.orThrow(s.actor, { ...off, dndEmail: true, dndSms: true });
    await setConsent.orThrow(s.actor, { ...off, dndEmail: true, dndSms: true });
    await processEvents();
    expect((await runs(w)).map((r) => r.prospectId).sort()).toEqual([p, q].sort());
  });

  it("a text that fails, once, and only on their own number", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({ type: "text_failed" }, [step("tag", { add: "bad number" })], { again: true });
    const text = async (phone: string) => {
      const [c] = await db.insert(conversations).values({ organizationId: s.organizationId, channel: "sms", contactPhone: `+1${phone}`, prospectId: p } as never).returning();
      const ref = `ac_${crypto.randomUUID()}`;
      await db.insert(messages).values({ organizationId: s.organizationId, conversationId: c.id, direction: "outbound", body: "Hi", status: "sent", provider: "quo", providerMessageId: ref } as never);
      return (status: "delivered" | "failed") => handleSmsEvent("quo", { kind: "status", eventId: crypto.randomUUID(), providerMessageId: ref, status }, {});
    };
    await (await text(`902${rnd()}`))("failed");
    await processEvents();
    expect(await runs(w)).toHaveLength(0);
    const mine = await text((await who(p)).phone!);
    await mine("failed");
    await mine("failed");
    await processEvents();
    expect(await runs(w)).toHaveLength(1);
    expect((await who(p)).tags).toEqual(["bad number"]);
  });
});

it("a step that moves itself along twice can't happen", async () => {
  const s = await setup();
  const p = await s.add();
  const w = await s.make({}, [step("pay", { what: "Fee", amount: "10", taxable: false })]);
  await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } });
  const [r] = await runs(w);
  await Promise.all([advanceRun(r.id), advanceRun(r.id)]);
  expect(await db.select().from(outboundPayRequests).where(eq(outboundPayRequests.prospectId, p))).toHaveLength(1);
  await setTags.orThrow(s.actor, { id: p, add: ["x"] });
});
