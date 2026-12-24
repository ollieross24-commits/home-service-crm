import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { notifications, organizations, outboundDeals, outboundMessages, outboundProspects, outboundWorkflowRuns, outboundWorkflows, tasks } from "@/server/db/schema";
import { addProspect, addToWorkflow, advanceRun, deleteWorkflow, listPipelines, listWorkflows, logCall, logReply, mergeProspects, onWorkflowEvent, processDueMessages, processDueRuns, prospectDetail, saveWorkflow, setConsent, setProspectDnc, setTags, stopWorkflowRun, switchWorkflow, workflowDetail } from "@/server/domain/outbound";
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
    expect(await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } })).toEqual({ added: 1, skipped: 0 });
    expect(await addToWorkflow.orThrow(s.actor, { workflowId: w, target: { ids: [p] } })).toEqual({ added: 0, skipped: 1 });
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

  it("does every kind of update", async () => {
    const s = await setup();
    const p = await s.add();
    const { actor: mate } = await addMember(s.actor, "sales", "Sam Rep");
    const [pipe] = await listPipelines(s.actor);
    const w = await s.make({}, [step("deal", { stageId: pipe.stages[0].id }), step("deal", { stageId: pipe.stages[1].id }), step("owner", { userId: mate.userId! }), step("todo", { title: "Ring them", hours: 2 }), step("call_back", { hours: 1 }), step("notify", { title: "Look at this one" })]);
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
    await expect(s.make({}, [step("owner", { userId: other.actor.userId! })])).rejects.toThrow(/team member/);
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
