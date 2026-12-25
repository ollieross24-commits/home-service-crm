import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TZDate } from "@date-fns/tz";
import { addDays, format } from "date-fns";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { notifications, organizations, outboundDeals, outboundMessages, outboundProspects, outboundWorkflowRuns, outboundWorkflows, tasks } from "@/server/db/schema";
import { addProspect, addToWorkflow, advanceRun, archiveField, createDeal, deleteWorkflow, listPipelines, listWorkflows, logCall, logReply, mergeProspects, onWorkflowEvent, processDueMessages, processDueRuns, prospectDetail, saveCustom, saveField, saveWorkflow, setConsent, setProspectDnc, setTags, startTimed, stopWorkflowRun, switchWorkflow, workflowDetail } from "@/server/domain/outbound";
import { processEvents } from "@/server/events/processor";
import { newStep, type Step, type StepOf, type StepType, type Trigger } from "@/lib/outbound-workflows";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

const step = <K extends StepType>(type: K, v: Partial<StepOf[K]> = {}): Step => ({ ...newStep(type), ...v }) as Step;
const email = (subject = "Hello") => step("email", { subject, body: "Hi {{first_name}}" });
const day = (n: number) => new Date(Date.now() + n * 86_400_000 + 1000);

async function setup() {
  const a = await createAgency(`Agency ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const add = async (consent = true, v: Record<string, unknown> = {}) => {
    const { id } = await addProspect.orThrow(a.actor, { company: "Island HVAC", phone: `902${rnd()}`, email: `p${rnd()}@x.test`, contactName: "Dana Smith", ...v } as never);
    if (consent) await setConsent.orThrow(a.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    return id;
  };
  const make = async (trigger: Partial<Trigger>, steps: Step[], more: { again?: boolean; stopOnReply?: boolean; stopOnBooked?: boolean; off?: boolean } = {}) => {
    const { id } = await saveWorkflow.orThrow(a.actor, { name: "Follow up", trigger: { type: "manual", value: "", rules: [], ...trigger }, steps, again: !!more.again, stopOnReply: more.stopOnReply ?? true, stopOnBooked: more.stopOnBooked ?? true });
    if (!more.off) await switchWorkflow.orThrow(a.actor, { id, on: true });
    return id;
  };
  const tag = async (id: string, t: string) => {
    await setTags.orThrow(a.actor, { id, add: [t] });
    await processEvents();
  };
  return { ...a, add, make, tag };
}
const runs = (workflowId: string) => systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, workflowId));
const words = (r: { log: { text: string }[] }) => r.log.map((l) => l.text);

describe("starting", () => {
  it("does nothing while it's off, then only for what happens after it's on", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({ type: "tag", value: "hot" }, [email()], { off: true });
    await s.tag(p, "hot");
    expect(await runs(w)).toHaveLength(0);
    await setTags.orThrow(s.actor, { id: p, add: [], remove: ["hot"] });
    await setTags.orThrow(s.actor, { id: p, add: ["hot"] });
    await switchWorkflow.orThrow(s.actor, { id: w, on: true });
    await processEvents();
    expect(await runs(w)).toHaveLength(0);
    const q = await s.add();
    await s.tag(q, "cold");
    expect(await runs(w)).toHaveLength(0);
    await s.tag(q, "hot");
    expect(mail.sent.map((m) => m.subject)).toEqual(["Hello"]);
    expect((await runs(w))[0]).toMatchObject({ status: "done", prospectId: q });
  });

  it("checks the filter, and never emails without consent", async () => {
    const s = await setup();
    const w = await s.make({ type: "tag", rules: [{ field: "city", op: "is", value: "Halifax" }] }, [email(), step("note", { body: "Tried" })]);
    await s.tag(await s.add(true, { city: "Moncton" }), "x");
    expect(await runs(w)).toHaveLength(0);
    await s.tag(await s.add(false, { city: "Halifax" }), "x");
    const [r] = await runs(w);
    expect(words(r)).toEqual(["Email not sent. No consent recorded", "Note added"]);
    expect(mail.sent).toHaveLength(0);
  });

  it("runs once per prospect unless repeats are on, and the same event never counts twice", async () => {
    const s = await setup();
    const p = await s.add();
    const once = await s.make({ type: "tag" }, [step("note", { body: "a" })]);
    const often = await s.make({ type: "tag" }, [step("note", { body: "b" })], { again: true });
    for (let i = 0; i < 7; i++) await s.tag(p, `t${i}`);
    expect(await runs(once)).toHaveLength(1);
    expect(await runs(often)).toHaveLength(5); // the daily cap that ends a loop
    const q = await s.add();
    const e = { id: crypto.randomUUID(), organizationId: s.organizationId, type: "outbound.tag_added", entityType: "outbound_prospect", entityId: q, payload: { tag: "z" }, actorUserId: null, occurredAt: new Date() };
    expect((await onWorkflowEvent(e))?.started).toBe(2);
    expect((await onWorkflowEvent(e))?.started).toBe(0);
  });

  it("two workflows that set each other off stop by themselves", async () => {
    const s = await setup();
    const a = await s.make({ type: "tag", value: "a" }, [step("tag", { add: "b", remove: "a" })], { again: true });
    const b = await s.make({ type: "tag", value: "b" }, [step("tag", { add: "a", remove: "b" })], { again: true });
    await setTags.orThrow(s.actor, { id: await s.add(), add: ["a"] });
    for (let i = 0; i < 20; i++) await processEvents();
    expect((await runs(a)).length + (await runs(b)).length).toBeLessThanOrEqual(10);
  });
});

describe("moving along", () => {
  it("waits, then carries on, and two servers can't do a step twice", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, [email("First"), step("wait", { minutes: 1440 }), email("Second")]);
    expect(await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } })).toMatchObject({ added: 1, skipped: 0 });
    expect(await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } })).toMatchObject({ added: 0, skipped: 1 });
    await processDueRuns();
    await processDueMessages();
    expect(mail.sent.map((m) => m.subject)).toEqual(["First"]);
    await processDueRuns(day(0.5));
    expect((await workflowDetail(s.actor, w)).here).toEqual({ [(await runs(w))[0].steps[1].id]: 1 });
    const [r] = await runs(w);
    await Promise.all([advanceRun(r.id, day(1)), advanceRun(r.id, day(1)), advanceRun(r.id, day(1))]);
    await processDueMessages(day(1));
    expect(mail.sent.map((m) => m.subject)).toEqual(["First", "Second"]);
    expect((await runs(w))[0]).toMatchObject({ status: "done", stepId: null });
  });

  it("starts some at a time, and whoever answers before their turn doesn't start", async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await s.add());
    const w = await s.make({}, [email("Hello")]);
    // Somebody already in it doesn't take up a place.
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [ids[0]] } });
    const r = await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids }, batches: { size: 2, every: "1d", working: false } });
    expect(r).toMatchObject({ added: 4, skipped: 1, now: 2 });
    await processDueRuns();
    await processDueMessages();
    expect(mail.sent).toHaveLength(3);
    const waiting = (await runs(w)).filter((x) => x.status === "active");
    expect(waiting).toHaveLength(2);
    await logReply.orThrow(s.actor, { prospectId: waiting[0].prospectId, body: "Already sorted" } as never);
    await processEvents();
    await processDueRuns(day(1.01));
    await processDueMessages(day(1.01));
    expect(mail.sent).toHaveLength(4);
    await expect(addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids }, batches: { size: 0, every: "1d" } })).rejects.toThrow(/at least 1/);
  });

  it("takes the branch that fits, then the steps after it", async () => {
    const s = await setup();
    const w = await s.make({}, [step("if", { rules: [{ field: "tags", op: "has", value: "vip" }], yes: [step("note", { body: "vip" }), step("tag", { add: "white glove" })], no: [step("tag", { add: "standard" })] }), step("tag", { add: "after" })]);
    const [vip, other] = [await s.add(), await s.add()];
    await setTags.orThrow(s.actor, { id: vip, add: ["vip"] });
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [vip, other] } });
    await processDueRuns();
    const tags = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0].tags;
    expect(await tags(vip)).toEqual(["vip", "white glove", "after"]);
    expect(await tags(other)).toEqual(["standard", "after"]);
  });

  it("goes one way when they answer and the other when they don't", async () => {
    const s = await setup();
    const w = await s.make({}, [step("wait_reply", { minutes: 1440, yes: [step("tag", { add: "talking" })], no: [step("tag", { add: "quiet" })] })]);
    const [yes, no] = [await s.add(), await s.add()];
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [yes, no] } });
    await processDueRuns();
    await logReply.orThrow(s.actor, { prospectId: yes, body: "Sounds good" } as never);
    await processEvents();
    await processDueRuns(day(1));
    const tagsOf = async (id: string) => (await prospectDetail(s.actor, id)).prospect.tags;
    expect(await tagsOf(yes)).toEqual(["talking"]);
    expect(await tagsOf(no)).toEqual(["quiet"]);
  });

  it("waits until something happens, and goes the other way when it doesn't", async () => {
    const s = await setup();
    const until = (on: { type: "tag" | "booked" | "score" | "call"; value: string }, minutes = 1440) => step("until", { minutes, on, yes: [step("note", { body: "It did" })], no: [step("tag", { add: "too late" })] });
    const w = await s.make({}, [until({ type: "tag", value: "Hot" }), step("tag", { add: "after" })]);
    const [yes, no] = [await s.add(), await s.add()];
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [yes, no] } });
    await processDueRuns();
    // The wrong tag isn't it, and neither is somebody else's.
    await s.tag(yes, "warm");
    expect((await runs(w)).every((r) => r.status === "active" && r.waiting)).toBe(true);
    await s.tag(yes, "hot");
    const of = async (id: string) => (await runs(w)).find((r) => r.prospectId === id)!;
    expect(await of(yes)).toMatchObject({ status: "done" });
    expect(words(await of(yes))).toContain("It happened: A tag is added");
    expect(await of(no)).toMatchObject({ status: "active", waiting: true });
    await processDueRuns(day(1));
    expect(words(await of(no))).toContain("Didn't happen in 1 day: A tag is added");
    const tagsOf = async (id: string) => (await prospectDetail(s.actor, id)).prospect.tags;
    expect((await tagsOf(no)).sort()).toEqual(["after", "too late"]);
    expect((await tagsOf(yes)).sort()).toEqual(["after", "hot", "warm"]);
  });

  it("goes on when the thing it waits for would normally take them out", async () => {
    const s = await setup();
    const w = await s.make({}, [step("until", { minutes: 1440, on: { type: "call", value: "not_interested" }, yes: [step("tag", { add: "keen" })], no: [] })]);
    const [keen, other] = [await s.add(), await s.add()];
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [keen, other] } });
    await processDueRuns();
    await logCall.orThrow(s.actor, { prospectId: keen, outcome: "not_interested" } as never);
    await logReply.orThrow(s.actor, { prospectId: other, body: "Hello" } as never);
    await processEvents();
    const all = await runs(w);
    expect(all.find((r) => r.prospectId === keen)).toMatchObject({ status: "done" });
    expect(all.find((r) => r.prospectId === other)).toMatchObject({ status: "stopped", detail: "They replied" });
  });

  it("only waits for what can happen halfway", async () => {
    const s = await setup();
    const on = (type: string, value = "") => s.make({}, [{ ...step("until"), on: { type, value }, no: [step("tag", { add: "x" })] } as never]);
    for (const t of ["added", "replied", "manual", "date", "quiet"]) await expect(on(t)).rejects.toThrow(/something else to wait for/);
    await expect(on("score")).rejects.toThrow(/which score to wait for/);
    await expect(on("score", "20")).resolves.toEqual(expect.any(String));
    await expect(s.make({}, [step("until")])).rejects.toThrow(/one of the branches/);
  });

  it("does every kind of update", async () => {
    const s = await setup();
    const p = await s.add();
    const { actor: mate } = await addMember(s.actor, "sales", "Sam Rep");
    const [pipe] = await listPipelines(s.actor);
    const w = await s.make({}, [step("deal", { stageId: pipe.stages[0].id }), step("deal", { stageId: pipe.stages[1].id }), step("owner", { userIds: [mate.userId!] }), step("todo", { title: "Ring them", hours: 2 }), step("call_back", { hours: 1 }), step("notify", { title: "Look at this one" })]);
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } });
    await processDueRuns();
    const deals = await systemDb().select().from(outboundDeals).where(eq(outboundDeals.prospectId, p));
    expect(deals).toHaveLength(1);
    expect(deals[0].stageId).toBe(pipe.stages[1].id);
    const [todo] = await systemDb().select().from(tasks).where(eq(tasks.entityId, p));
    expect(todo).toMatchObject({ title: "Ring them", assigneeId: mate.userId });
    const [row] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, p));
    expect(row.ownerId).toBe(mate.userId);
    expect(row.nextCallAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), eq(notifications.type, "outbound.workflow")))).toHaveLength(1);
    expect((await runs(w))[0].status).toBe("done");
  });
});

describe("stopping", () => {
  it("stops when they reply, when you reach them by phone, and when marked do not call", async () => {
    const s = await setup();
    const w = await s.make({}, [step("wait", { minutes: 60 }), email()]);
    const [a, b, c, d] = [await s.add(), await s.add(), await s.add(), await s.add()];
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [a, b, c, d] } });
    await processDueRuns();
    await logReply.orThrow(s.actor, { prospectId: a, body: "Not now" } as never);
    await logCall.orThrow(s.actor, { prospectId: b, outcome: "not_interested" } as never);
    await logCall.orThrow(s.actor, { prospectId: d, outcome: "no_answer" } as never);
    await processEvents();
    await setProspectDnc.orThrow(s.actor, { id: c, dnc: true });
    await processDueRuns(day(1));
    await processDueMessages(day(1));
    const by = Object.fromEntries((await runs(w)).map((r) => [r.prospectId, `${r.status}: ${r.detail}`]));
    expect(by).toEqual({ [a]: "stopped: They replied", [b]: "stopped: You reached them by phone", [c]: "stopped: Marked do not call", [d]: "done: null" });
    expect(mail.sent).toHaveLength(1);
  });

  it("turning it off, taking someone out or deleting it also stops what was waiting to go out", async () => {
    const s = await setup();
    const w = await s.make({}, [email(), step("wait", { minutes: 60 }), email("Later")]);
    const [a, b] = [await s.add(), await s.add()];
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [a, b] } });
    await processDueRuns(); // written, not yet sent
    const [ra] = (await runs(w)).filter((r) => r.prospectId === a);
    await stopWorkflowRun.orThrow(s.actor, { id: ra.id });
    expect(await switchWorkflow.orThrow(s.actor, { id: w, on: false })).toEqual({ stopped: 1 });
    await processDueRuns(day(2));
    await processDueMessages(day(2));
    expect(mail.sent).toHaveLength(0);
    expect((await systemDb().select().from(outboundMessages).where(eq(outboundMessages.organizationId, s.organizationId))).map((m) => m.status)).toEqual(["canceled", "canceled"]);
    await expect(addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [a] } })).rejects.toThrow(/Turn the workflow on/);
    await deleteWorkflow.orThrow(s.actor, { id: w });
    expect(await listWorkflows(s.actor)).toHaveLength(0);
  });

  it("an edit doesn't move people who are already in it", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, [step("wait", { minutes: 60 }), step("tag", { add: "old" })]);
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } });
    await processDueRuns();
    await saveWorkflow.orThrow(s.actor, { id: w, name: "Follow up", trigger: { type: "manual", value: "", rules: [] }, steps: [step("tag", { add: "new" })], again: false, stopOnReply: true, stopOnBooked: true });
    await processDueRuns(day(1));
    expect((await prospectDetail(s.actor, p)).prospect.tags).toEqual(["old"]);
  });

  it("merging two people in the same workflow keeps one of them in it", async () => {
    const s = await setup();
    const [a, b] = [await s.add(), await s.add()];
    const w = await s.make({}, [step("wait", { minutes: 60 }), step("note", { body: "x" })]);
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [a, b] } });
    await mergeProspects.orThrow(s.actor, { keepId: a, dropId: b });
    expect((await runs(w)).map((r) => [r.prospectId, r.status]).sort()).toEqual([[a, "active"], [a, "stopped"]]);
  });
});

describe("limits", () => {
  it("won't turn on unfinished, without a mailing address, or with somebody else's records", async () => {
    const s = await setup();
    const w = await s.make({}, [step("text")], { off: true });
    await expect(switchWorkflow.orThrow(s.actor, { id: w, on: true })).rejects.toThrow(/write the text/);
    await systemDb().update(organizations).set({ addressLine1: null }).where(eq(organizations.id, s.organizationId));
    const e = await s.make({}, [email()], { off: true });
    await expect(switchWorkflow.orThrow(s.actor, { id: e, on: true })).rejects.toThrow(/mailing address/);
    const other = await createAgency(`Other ${rnd()}`);
    const [theirs] = await listPipelines(other.actor);
    await expect(s.make({}, [step("deal", { stageId: theirs.stages[0].id })])).rejects.toThrow(/Stage/);
    await expect(s.make({}, [step("owner", { userIds: [other.actor.userId!] })])).rejects.toThrow(/team member/);
    for (const f of [() => switchWorkflow.orThrow(other.actor, { id: w, on: true }), () => deleteWorkflow.orThrow(other.actor, { id: w }), () => workflowDetail(other.actor, w)]) await expect(f()).rejects.toThrow(/not found/i);
    const plain = await createOrgWithOwner(`Plumber ${rnd()}`);
    await expect(listWorkflows(plain.actor)).rejects.toThrow(/not found/i);
  });

  it("stops when the business loses access", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({}, [step("wait", { minutes: 60 }), email()]);
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } });
    await processDueRuns();
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.organizationId));
    await processDueRuns(day(1));
    expect((await runs(w))[0]).toMatchObject({ status: "stopped" });
    expect((await systemDb().select().from(outboundWorkflows).where(eq(outboundWorkflows.id, w)))[0].enabledAt).not.toBeNull();
  });
});

describe("starting by the clock", () => {
  const TZ = "America/Halifax";
  /** 3 in the afternoon in Halifax, some days from today. */
  const at = (n: number, hour = 15) => new Date(new TZDate(addDays(new TZDate(Date.now(), TZ), n).setHours(hour, 0, 0, 0), TZ).getTime());
  const date = (n: number) => format(addDays(new TZDate(Date.now(), TZ), n), "yyyy-MM-dd");
  const note = () => step("note", { body: "Look" });
  async function timed() {
    const s = await setup();
    await systemDb().update(organizations).set({ timezone: TZ }).where(eq(organizations.id, s.organizationId));
    const on = (w: string, days: number) => systemDb().update(outboundWorkflows).set({ enabledAt: at(days) }).where(eq(outboundWorkflows.id, w));
    /** A deal that last changed stage `days` ago. */
    const deal = async (prospectId: string, days: number, v: Record<string, unknown> = {}) => {
      const { id } = await createDeal.orThrow(s.actor, { prospectId, ...v } as never);
      await systemDb().update(outboundDeals).set({ stageChangedAt: at(-days) }).where(eq(outboundDeals.id, id));
      return id;
    };
    return { ...s, on, deal };
  }
  const who = async (w: string) => (await runs(w)).map((r) => r.prospectId).sort();

  it("a deal that sits still starts it once, and deals from before it was on don't", async () => {
    const s = await timed();
    const [quiet, old, moving, closed] = [await s.add(), await s.add(), await s.add(), await s.add()];
    const id = await s.deal(quiet, 8);
    await s.deal(old, 60);
    await s.deal(moving, 2);
    await systemDb().update(outboundDeals).set({ status: "lost" }).where(eq(outboundDeals.id, await s.deal(closed, 8)));
    const w = await s.make({ type: "quiet", days: 7 }, [note()], { again: true });
    await s.on(w, -10);
    expect(await startTimed(at(0))).toBe(1);
    expect(await who(w)).toEqual([quiet]);
    await processDueRuns(at(0));
    expect((await runs(w))[0].status).toBe("done");
    // Still sitting there the next day: they've had theirs.
    expect(await startTimed(at(1))).toBe(0);
    expect(await who(w)).toEqual([quiet]);
    // It moves, then stops again: that's a new one.
    await systemDb().update(outboundDeals).set({ stageChangedAt: at(1) }).where(eq(outboundDeals.id, id));
    await processDueRuns(at(9));
    expect(await startTimed(at(9))).toBeGreaterThanOrEqual(1);
    expect((await who(w)).filter((x) => x === quiet)).toHaveLength(2);
  });

  it("only looks at the stage you picked, and people your rules fit", async () => {
    const s = await timed();
    const [pipe] = await listPipelines(s.actor);
    const [here, elsewhere, wrong] = [await s.add(true, { city: "Halifax" }), await s.add(true, { city: "Halifax" }), await s.add(true, { city: "Truro" })];
    await s.deal(here, 5, { pipelineId: pipe.id, stageId: pipe.stages[1].id });
    await s.deal(elsewhere, 5, { pipelineId: pipe.id, stageId: pipe.stages[0].id });
    await s.deal(wrong, 5, { pipelineId: pipe.id, stageId: pipe.stages[1].id });
    const w = await s.make({ type: "quiet", days: 3, value: pipe.stages[1].id, rules: [{ field: "city", op: "is", value: "Halifax" }] }, [note()]);
    await s.on(w, -4);
    await startTimed(at(0));
    expect(await who(w)).toEqual([here]);
  });

  it("starts before a date, from 9 in the morning, once", async () => {
    const s = await timed();
    const f = await saveField.orThrow(s.actor, { label: "Renewal", type: "date", options: [] });
    const [soon, later, empty] = [await s.add(), await s.add(), await s.add()];
    await saveCustom.orThrow(s.actor, { id: soon, values: { renewal: date(30) } });
    await saveCustom.orThrow(s.actor, { id: later, values: { renewal: date(31) } });
    const w = await s.make({ type: "date", value: "renewal", days: -30 }, [note()], { again: true });
    await s.on(w, -5);
    expect(await startTimed(at(0, 8))).toBe(0);
    expect(await startTimed(at(0, 9))).toBe(1);
    expect(await who(w)).toEqual([soon]);
    await processDueRuns(at(0));
    expect(await startTimed(at(0, 16))).toBe(0);
    // The next day it's the other one's turn, and nobody goes twice.
    expect(await startTimed(at(1))).toBe(1);
    expect(await who(w)).toEqual([soon, later].sort());
    expect(await who(w)).not.toContain(empty);
    await archiveField.orThrow(s.actor, { id: f.id } as never);
    await processDueRuns(at(1));
    expect(await startTimed(at(2))).toBe(0);
  });

  it("comes round every year, but never before the date itself or before it was turned on", async () => {
    const s = await timed();
    await saveField.orThrow(s.actor, { label: "Birthday", type: "date", options: [] });
    const [born, unborn, yesterday] = [await s.add(), await s.add(), await s.add()];
    const y = Number(date(0).slice(0, 4));
    await saveCustom.orThrow(s.actor, { id: born, values: { birthday: `1980${date(0).slice(4)}` } });
    await saveCustom.orThrow(s.actor, { id: unborn, values: { birthday: `${y + 3}${date(0).slice(4)}` } });
    await saveCustom.orThrow(s.actor, { id: yesterday, values: { birthday: `1980${date(-1).slice(4)}` } });
    const w = await s.make({ type: "date", value: "birthday", yearly: true }, [note()], { again: true });
    await s.on(w, 0);
    await startTimed(at(0, 16));
    expect(await who(w)).toEqual([born]);
    // Repeats can't be off for something that comes round every year.
    const once = await s.make({ type: "date", value: "birthday", yearly: true }, [note()], { off: true });
    expect((await systemDb().select().from(outboundWorkflows).where(eq(outboundWorkflows.id, once)))[0].again).toBe(true);
    // Odd things typed into the record can't break it.
    await systemDb().update(outboundProspects).set({ custom: { birthday: "soon" } }).where(eq(outboundProspects.id, unborn));
    await processDueRuns(at(0, 16));
    expect(await startTimed(at(0, 17))).toBe(0);
  });

  it("uses a deal's close date, and leaves out people marked do not call", async () => {
    const s = await timed();
    const [a, dnc] = [await s.add(), await s.add()];
    for (const p of [a, dnc]) await s.deal(p, 1, { expectedClose: date(2) });
    await setProspectDnc.orThrow(s.actor, { id: dnc, dnc: true });
    const w = await s.make({ type: "date", value: "deal.close", days: -2 }, [note()]);
    await s.on(w, -1);
    await startTimed(at(0));
    expect(await who(w)).toEqual([a]);
  });

  it("two timers at once start nobody twice, and a closed business starts nobody", async () => {
    const s = await timed();
    for (let i = 0; i < 4; i++) await s.deal(await s.add(), 5);
    const w = await s.make({ type: "quiet", days: 4 }, [note()], { again: true });
    await s.on(w, -4);
    await Promise.all([startTimed(at(0)), startTimed(at(0)), startTimed(at(0))]);
    expect(await runs(w)).toHaveLength(4);
    const other = await timed();
    await other.deal(await other.add(), 5);
    const theirs = await other.make({ type: "quiet", days: 4 }, [note()]);
    await other.on(theirs, -4);
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, other.organizationId));
    await startTimed(at(0));
    expect(await runs(theirs)).toHaveLength(0);
  });

  it("needs a real date or stage of this business", async () => {
    const s = await timed();
    await saveField.orThrow(s.actor, { label: "Trucks", type: "number", options: [] });
    const w = await s.make({ type: "date" }, [note()], { off: true });
    await expect(switchWorkflow.orThrow(s.actor, { id: w, on: true })).rejects.toThrow(/which date/);
    for (const value of ["trucks", "nope", "x'; drop table outbound_prospects; --"]) await expect(s.make({ type: "date", value }, [note()])).rejects.toThrow(/Date/);
    const [theirs] = await listPipelines((await createAgency(`Other ${rnd()}`)).actor);
    for (const value of [theirs.stages[0].id, "nope"]) await expect(s.make({ type: "quiet", days: 3, value }, [note()])).rejects.toThrow(/Stage/);
  });
});

describe("the newer steps", () => {
  const run = async (s: Awaited<ReturnType<typeof setup>>, w: string, ids: string[], now?: Date) => {
    await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids } });
    await processDueRuns(now);
  };
  const prospect = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];

  it("a tag taken off starts one", async () => {
    const s = await setup();
    const p = await s.add();
    const w = await s.make({ type: "untag", value: "hot" }, [step("note", { body: "Cooled" })]);
    await s.tag(p, "hot");
    expect(await runs(w)).toHaveLength(0);
    await setTags.orThrow(s.actor, { id: p, remove: ["hot"] });
    await processEvents();
    expect((await runs(w))[0]).toMatchObject({ prospectId: p, status: "done" });
  });

  it("waits for a good time on the prospect's own clock", async () => {
    const s = await setup();
    const p = await s.add(true, { region: "BC" });
    const tz = (await prospect(p)).timezone!;
    expect(tz).toBe("America/Vancouver");
    const w = await s.make({}, [step("window", { days: [0, 1, 2, 3, 4, 5, 6], from: "09:00", to: "17:00" }), step("tag", { add: "sent" })]);
    const late = new Date(new TZDate(new TZDate(Date.now(), tz).setHours(20, 0, 0, 0), tz).getTime() + 86_400_000);
    await run(s, w, [p], late);
    const [r] = await runs(w);
    expect(r).toMatchObject({ status: "active", waiting: true });
    expect(new TZDate(r.dueAt.getTime(), tz).getHours()).toBe(9);
    expect(r.dueAt.getTime()).toBeGreaterThan(late.getTime());
    await processDueRuns(r.dueAt);
    expect((await prospect(p)).tags).toEqual(["sent"]);
  });

  it("splits people by lot, each into one group", async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 24; i++) ids.push(await s.add(false));
    const w = await s.make({}, [step("split", { percent: 50, yes: [step("tag", { add: "a" })], no: [step("tag", { add: "b" })] }), step("tag", { add: "after" })]);
    await run(s, w, ids);
    const tags = (await systemDb().select({ tags: outboundProspects.tags }).from(outboundProspects).where(eq(outboundProspects.organizationId, s.organizationId))).map((x) => x.tags.join(" "));
    expect(tags.every((t) => t === "a after" || t === "b after")).toBe(true);
    expect(new Set(tags).size).toBe(2);
  });

  it("fills in details of every kind, and refuses what doesn't fit", async () => {
    const s = await setup();
    const p = await s.add();
    const made: string[] = [];
    for (const f of [{ label: "Renewal", type: "date" }, { label: "Size", type: "select", options: ["Small", "Big"] }, { label: "Member", type: "checkbox" }, { label: "Trucks", type: "number" }, { label: "City", type: "text" }]) made.push((await saveField.orThrow(s.actor, { options: [], ...f } as never)).id);
    const w = await s.make({}, [step("field", { key: "renewal", value: "365" }), step("field", { key: "size", value: "Big" }), step("field", { key: "member", value: "true" }), step("field", { key: "trucks", value: "4" }), step("field", { key: "own.niche", value: "Roofing" }), step("field", { key: "own.city", value: "" }), step("field", { key: "city", value: "Halifax" })]);
    await run(s, w, [p]);
    const row = await prospect(p);
    expect(row).toMatchObject({ niche: "Roofing", city: null, custom: { size: "Big", member: true, trucks: 4, city: "Halifax" } });
    expect(new Date(String(row.custom.renewal)).getTime() - Date.now()).toBeGreaterThan(363 * 86_400_000);
    for (const bad of [{ key: "size", value: "Huge" }, { key: "trucks", value: "many" }, { key: "renewal", value: "soon" }, { key: "email", value: "x@y.test" }, { key: "__proto__", value: "x" }, { key: "constructor", value: "x" }]) await expect(s.make({}, [step("field", bad)]), bad.key).rejects.toThrow();
    // The field is gone by the time it runs: skipped, and the rest carries on.
    const q = await s.add();
    await archiveField.orThrow(s.actor, { id: made[3] } as never);
    await run(s, w, [q]);
    expect(words((await runs(w)).find((r) => r.prospectId === q)!)).toEqual(expect.arrayContaining(["Fill in a detail: skipped. Detail not found.", "Niche set to Roofing"]));
  });

  it("starts and stops other workflows, and a circle ends by itself", async () => {
    const s = await setup();
    const p = await s.add();
    const long = await s.make({}, [step("wait", { minutes: 600 }), step("tag", { add: "late" })]);
    const start = await s.make({}, [step("flow", { workflowId: long, leave: false }), step("tag", { add: "started" })]);
    const stop = await s.make({}, [step("flow", { workflowId: long, leave: true })]);
    await run(s, start, [p]);
    expect((await runs(long))[0]).toMatchObject({ prospectId: p, status: "active", waiting: true });
    expect((await prospect(p)).tags).toEqual(["started"]);
    await run(s, stop, [p]);
    expect((await runs(long))[0]).toMatchObject({ status: "stopped", detail: "Taken out by Follow up" });

    const one = await s.make({}, [step("note", { body: "x" })], { again: true });
    const two = await s.make({}, [step("flow", { workflowId: one, leave: false })], { again: true });
    await saveWorkflow.orThrow(s.actor, { id: one, name: "One", trigger: { type: "manual", value: "", rules: [] }, steps: [step("flow", { workflowId: two, leave: false })], again: true, stopOnReply: true, stopOnBooked: true });
    await run(s, one, [p]);
    for (let i = 0; i < 12; i++) await processDueRuns(day(0));
    expect((await runs(one)).length).toBeLessThanOrEqual(5);
    expect((await runs(two)).length).toBeLessThanOrEqual(5);
    expect([...(await runs(one)), ...(await runs(two))].every((r) => r.status === "done")).toBe(true);

    await expect(saveWorkflow.orThrow(s.actor, { id: one, name: "One", trigger: { type: "manual", value: "", rules: [] }, steps: [step("flow", { workflowId: one, leave: false })], again: true, stopOnReply: true, stopOnBooked: true })).rejects.toThrow(/itself/);
    const other = await setup();
    await expect(other.make({}, [step("flow", { workflowId: one, leave: true })])).rejects.toThrow(/Workflow/);
  });

  it("doesn't start one that's off", async () => {
    const s = await setup();
    const p = await s.add();
    const off = await s.make({}, [email()], { off: true });
    const w = await s.make({}, [step("flow", { workflowId: off, leave: false })]);
    await run(s, w, [p]);
    expect(await runs(off)).toHaveLength(0);
    expect(words((await runs(w))[0])).toEqual(["Not started. Follow up is off"]);
  });

  it("closes their newest open deal, or does nothing without one", async () => {
    const s = await setup();
    const [p, none] = [await s.add(), await s.add()];
    const { id } = await createDeal.orThrow(s.actor, { prospectId: p } as never);
    const lost = await s.make({ type: "lost" }, [step("tag", { add: "try later" })]);
    const w = await s.make({}, [step("close", { status: "lost", reason: "Never answered" })]);
    await run(s, w, [p, none]);
    expect((await systemDb().select().from(outboundDeals).where(eq(outboundDeals.id, id)))[0]).toMatchObject({ status: "lost", lostReason: "Never answered" });
    await processEvents();
    expect((await runs(lost)).map((r) => r.prospectId)).toEqual([p]);
    expect(words((await runs(w)).find((r) => r.prospectId === none)!)).toEqual(["No open deal to close"]);
  });
});
