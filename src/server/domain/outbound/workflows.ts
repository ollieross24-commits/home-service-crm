import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { addDays, format, startOfDay } from "date-fns";
import { and, asc, desc, eq, exists, gte, inArray, lte, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import { memberships, outboundDeals, outboundMessages, outboundNotes, outboundProspects, outboundStages, outboundWorkflowRuns, outboundWorkflows, tasks } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { batchInput } from "@/lib/batches";
import { CLOSE_DATE, OWN_DETAILS, STEP_INFO, TIMED, TRIGGER_INFO, after, branches, datesFor, enter, findStep, flat, goalFor, goodTime, payCents, stepInput, stepProblem, triggerInput, triggerMatches, waitLabel, workflowProblem, zoned, MAX_STEPS, type Step, type Trigger } from "@/lib/outbound-workflows";
import { askedFor } from "@/lib/file-requests";
import { formatMoney } from "@/lib/money";
import { isConnect } from "@/lib/outbound";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { DomainError, invalid, notFound, precondition } from "../_core/errors";
import { courseOf, endPlace, givePlace } from "../courses";
import { notifyUser } from "../notifications";
import { agencyQuery, assertAgency, assertList, assertMember, detailsChanged, liveAgency, recordActivity, visitorCtx, type Prospect } from "./gate";
import { addRequests } from "./file-requests";
import { changeScore, changeTags, cleanTag, fieldsIn, mergeCustom, ruleSql, targetIds, targetInput } from "./contacts";
import { appPayload, outApp, sendToApp, type AppSend } from "./apps";
import { markLastMeeting } from "./bookings";
import { mayAsk, requestFromWorkflow } from "./pay-requests";
import { proposalFromTemplate, templateOf } from "./proposals";
import { freshReport, reportFor } from "./site-checks";
import { insertDeal, moveDealTx } from "./deals";
import { assertTeam, giveTo, takeTurn } from "./sharing";
import { assertAddress, checkWords, orgOf, queueMessage, timesFor } from "./messages";

/**
 * The engine behind workflows. A run is one prospect going through one workflow. Each move happens in one database
 * transaction with the run locked, so a step is done once or not at all, however many servers wake up together.
 */

const W = outboundWorkflows;
const R = outboundWorkflowRuns;
const M = outboundMessages;
const P = outboundProspects;
type Workflow = typeof W.$inferSelect;
type Run = typeof R.$inferSelect;

/** Two workflows can set each other off. Nobody goes through the same one more than this many times in a day. */
const STARTS_PER_DAY = 5;

// ---- Making and changing ----

const workflowInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name the workflow").max(100),
  trigger: triggerInput,
  steps: z.array(stepInput).max(MAX_STEPS, `Use up to ${MAX_STEPS} steps`),
  again: z.boolean(),
  stopOnReply: z.boolean(),
  stopOnBooked: z.boolean(),
});

/**
 * Everything a trigger or step points at must belong to this business. `self` is the workflow being saved. A step that
 * asks for money needs somebody who can take payments, unless it's in `had` word for word already.
 */
async function assertRefs(tx: Tx, actor: Actor, trigger: Trigger, steps: Step[], self?: string, had: Step[] = []) {
  const asked = new Set(flat(had).flatMap((s) => (s.type === "pay" ? [asks(s)] : [])));
  if (trigger.type === "quiet" && trigger.value) await stageOf(tx, actor.organizationId, trigger.value);
  if (trigger.type === "date" && trigger.value && trigger.value !== CLOSE_DATE && !(await dateField(tx, actor.organizationId, trigger.value))) throw notFound("Date");
  for (const s of flat(steps)) {
    if (s.type === "todo" || s.type === "notify") await assertMember(tx, actor, s.userId);
    else if (s.type === "owner" && s.userIds.length) await assertTeam(tx, actor, s.userIds);
    else if (s.type === "list") await assertList(tx, actor, s.listId);
    else if (s.type === "field" && s.key) await filledIn(tx, actor.organizationId, {}, s, new Date());
    else if (s.type === "flow" && s.workflowId) {
      if (s.workflowId === self) throw precondition("A workflow can't start or stop itself. Choose a different one.");
      await otherWorkflow(tx, actor.organizationId, s.workflowId);
    } else if (s.type === "pay" && !asked.has(asks(s))) mayAsk(actor);
    else if (s.type === "proposal" && s.templateId) await templateOf(tx, actor.organizationId, s.templateId);
    else if (s.type === "course" && s.courseId) await courseOf(tx, actor.organizationId, s.courseId);
    else if (s.type === "app" && s.appId) await outApp(tx, actor.organizationId, s.appId);
    else if (s.type === "deal" && s.stageId) await stageOf(tx, actor.organizationId, s.stageId);
    else if ((s.type === "text" || s.type === "email") && !stepProblem(s)) await checkWords(tx, actor.organizationId, s.type === "text" ? { channel: "sms", body: s.body } : { channel: "email", subject: s.subject, body: s.body });
  }
}

const asks = (s: Extract<Step, { type: "pay" }>) => JSON.stringify([s.what, payCents(s), s.taxable]);

/** The person's own fields with this one filled in, or cleared. Throws when the value doesn't fit the field. */
async function filledIn(tx: Tx, organizationId: string, custom: Record<string, unknown>, s: { key: string; value: string }, now: Date): Promise<{ set: Partial<typeof P.$inferInsert>; said: string }> {
  const own = OWN_DETAILS.find((x) => x.key === s.key);
  const f = own ? null : (await fieldsIn(tx, organizationId)).find((x) => x.key === s.key);
  if (!own && !f) throw notFound("Detail");
  const said = (value: string) => `${(own ?? f!).label} ${value ? `set to ${value}` : "cleared"}`;
  if (own) return { set: { [own.column]: s.value.slice(0, 80) || null }, said: said(s.value.slice(0, 80)) };
  let value = s.value;
  if (f!.type === "date" && value) {
    const days = Number(value);
    if (!Number.isInteger(days) || Math.abs(days) > 3650) throw invalid(`Say how many days from then ${f!.label} should be`);
    value = format(addDays(zoned(now, (await orgOf(tx, organizationId)).timezone), days), "yyyy-MM-dd");
  }
  const set = { custom: await mergeCustom(tx, organizationId, custom, { [s.key]: value }) };
  return { set, said: said(f!.type === "checkbox" ? (set.custom[s.key] ? "yes" : "no") : value) };
}

const dateField = async (tx: Tx, organizationId: string, key: string) => (await fieldsIn(tx, organizationId)).find((f) => f.key === key && f.type === "date");

async function otherWorkflow(tx: Tx, organizationId: string, id: string): Promise<Workflow> {
  const [w] = await tx.select().from(W).where(and(eq(W.id, id), eq(W.organizationId, organizationId)));
  if (!w) throw notFound("Workflow");
  return w;
}

async function stageOf(tx: Tx, organizationId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Stage");
  const [s] = await tx.select().from(outboundStages).where(and(eq(outboundStages.id, id), eq(outboundStages.organizationId, organizationId)));
  if (!s) throw notFound("Stage");
  return s;
}

async function getWorkflowRow(tx: Tx, organizationId: string, id: string): Promise<Workflow> {
  const [w] = await tx.select().from(W).where(and(eq(W.id, id), eq(W.organizationId, organizationId))).for("update");
  if (!w) throw notFound("Workflow");
  return w;
}

async function assertReady(tx: Tx, organizationId: string, trigger: Trigger, steps: Step[]) {
  const problem = workflowProblem(steps, trigger);
  if (problem) throw precondition(`${problem}.`);
  if (flat(steps).some((s) => s.type === "email")) assertAddress(await orgOf(tx, organizationId));
}

/** A workflow works on everybody's prospects, so it's not for somebody who only sees their own. */
function assertMayChange(actor: Pick<Actor, "ownProspectsOnly">) {
  if (actor.ownProspectsOnly) throw precondition("Workflows run for everybody's prospects. Ask somebody who sees all of them to change one.");
}

export const saveWorkflow = defineCommand({
  name: "outbound.saveWorkflow",
  permission: "leads.edit",
  input: workflowInput,
  run: async ({ tx, actor }, { id, ...v }) => {
    await assertAgency(tx, actor);
    assertMayChange(actor);
    const org = actor.organizationId;
    // Every year means going through again.
    if (v.trigger.type === "date" && v.trigger.yearly) v.again = true;
    const w = id ? await getWorkflowRow(tx, org, id) : null;
    await assertRefs(tx, actor, v.trigger, v.steps, id, w?.steps);
    if (id && w) {
      if (w.enabledAt) await assertReady(tx, org, v.trigger, v.steps);
      await tx.update(W).set(v).where(eq(W.id, id));
      return { id };
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(W).where(eq(W.organizationId, org));
    if (n >= 100) throw precondition("You have 100 workflows. Delete one first.");
    const [row] = await tx.insert(W).values({ organizationId: org, ...v, createdBy: actor.userId }).returning({ id: W.id });
    return row;
  },
});

export const copyWorkflow = defineCommand({
  name: "outbound.copyWorkflow",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    assertMayChange(actor);
    const w = await getWorkflowRow(tx, actor.organizationId, id);
    const [row] = await tx.insert(W).values({ organizationId: w.organizationId, name: `${w.name.slice(0, 90)} (copy)`, trigger: w.trigger, steps: w.steps, again: w.again, stopOnReply: w.stopOnReply, stopOnBooked: w.stopOnBooked, createdBy: actor.userId }).returning({ id: W.id });
    return row;
  },
});

/** Turning one off takes everybody out of it, and nothing it wrote goes out later. */
export const switchWorkflow = defineCommand({
  name: "outbound.switchWorkflow",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), on: z.boolean() }),
  run: async ({ tx, actor }, { id, on }) => {
    await assertAgency(tx, actor);
    assertMayChange(actor);
    const w = await getWorkflowRow(tx, actor.organizationId, id);
    if (on === !!w.enabledAt) return { stopped: 0 };
    if (on) {
      await assertRefs(tx, actor, w.trigger, w.steps, w.id);
      await assertReady(tx, actor.organizationId, w.trigger, w.steps);
    }
    await tx.update(W).set({ enabledAt: on ? new Date() : null }).where(eq(W.id, id));
    return { stopped: on ? 0 : await endRuns(tx, actor.organizationId, and(eq(R.workflowId, id), eq(R.status, "active"))!, "The workflow was turned off") };
  },
});

export const deleteWorkflow = defineCommand({
  name: "outbound.deleteWorkflow",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    assertMayChange(actor);
    await getWorkflowRow(tx, actor.organizationId, id);
    await endRuns(tx, actor.organizationId, and(eq(R.workflowId, id), eq(R.status, "active"))!, "The workflow was deleted");
    await tx.delete(W).where(eq(W.id, id));
  },
});

/** Stops runs and whatever they still had waiting to go out. */
async function endRuns(tx: Tx, organizationId: string, where: ReturnType<typeof and>, detail: string, status = "stopped") {
  const gone = await tx.update(R).set({ status, detail, endedAt: new Date() }).where(and(eq(R.organizationId, organizationId), where)).returning({ id: R.id });
  for (let i = 0; i < gone.length; i += 500)
    await tx.update(M).set({ status: "canceled", error: detail }).where(and(eq(M.organizationId, organizationId), eq(M.status, "scheduled"), inArray(M.runId, gone.slice(i, i + 500).map((g) => g.id))));
  return gone.length;
}

export const stopWorkflowRun = defineCommand({
  name: "outbound.stopWorkflowRun",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    if (!(await endRuns(tx, actor.organizationId, and(eq(R.id, id), eq(R.status, "active"))!, "Taken out by hand"))) throw precondition("They already finished.");
  },
});

/** Adds prospects by hand, whatever normally starts it. Skips people already in it, and past ones unless repeats are on. */
export const addToWorkflow = defineCommand({
  name: "outbound.addToWorkflow",
  permission: "leads.edit",
  input: z.object({ workflowId: z.uuid(), target: targetInput, batches: batchInput.nullish() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const w = await getWorkflowRow(tx, actor.organizationId, v.workflowId);
    if (!w.enabledAt) throw precondition("Turn the workflow on first.");
    const ids = await targetIds(tx, actor, v.target);
    let added = 0;
    const { first, at } = timesFor(new Date(), ids.length, v.batches, actor.timezone);
    for (let i = 0; i < ids.length; i += 500) {
      const open = await tx
        .select({ id: P.id })
        .from(P)
        .where(and(eq(P.organizationId, actor.organizationId), inArray(P.id, ids.slice(i, i + 500)), eq(P.dnc, false), sql`not exists (select 1 from outbound_workflow_runs r where r.workflow_id = ${w.id} and r.prospect_id = "outbound_prospects"."id" ${w.again ? sql`and r.status = 'active'` : sql``})`))
        .orderBy(asc(P.createdAt), asc(P.id));
      if (!open.length) continue;
      const rows = await tx.insert(R).values(open.map((p, k) => ({ organizationId: actor.organizationId, workflowId: w.id, prospectId: p.id, steps: w.steps, stepId: w.steps[0].id, startedBy: actor.userId, ...(v.batches ? { dueAt: at(added + k) } : {}) }))).onConflictDoNothing().returning({ prospectId: R.prospectId });
      for (const r of rows) await recordActivity(tx, actor, r.prospectId, { kind: "workflow", title: `Added to ${w.name}`, link: `/outbound/workflows/${w.id}` });
      added += rows.length;
    }
    return { added, skipped: ids.length - added, first, now: v.batches ? Math.min(v.batches.size, added) : added };
  },
});

// ---- Starting ----

export type WorkflowEvent = { id: string; organizationId: string; type: string; entityType: string | null; entityId: string | null; payload: unknown; actorUserId: string | null; occurredAt: Date | string };

const fits = async (tx: Tx, organizationId: string, prospectId: string, rules: Workflow["trigger"]["rules"]) =>
  !rules.length || (await tx.select({ id: P.id }).from(P).where(and(eq(P.organizationId, organizationId), eq(P.id, prospectId), ...rules.map(ruleSql)))).length > 0;

/**
 * Puts one prospect in. Null when they're in it already, went through before with repeats off, or went round too often
 * today.
 */
async function begin(tx: Tx, w: Workflow, prospectId: string, v: { eventId?: string; startedBy?: string | null; at?: Date } = {}): Promise<string | null> {
  if (!w.steps.length) return null;
  const now = v.at?.getTime() ?? Date.now();
  const past = await tx.select({ status: R.status, createdAt: R.createdAt }).from(R).where(and(eq(R.workflowId, w.id), eq(R.prospectId, prospectId)));
  if (past.some((r) => r.status === "active") || (past.length && !w.again) || past.filter((r) => r.createdAt.getTime() > now - 86400_000).length >= STARTS_PER_DAY) return null;
  const [r] = await tx.insert(R).values({ organizationId: w.organizationId, workflowId: w.id, prospectId, steps: w.steps, stepId: w.steps[0].id, eventId: v.eventId, startedBy: v.startedBy, ...(v.at ? { createdAt: v.at, dueAt: v.at } : {}) }).onConflictDoNothing().returning({ id: R.id });
  if (!r) return null;
  await recordActivity(tx, { organizationId: w.organizationId, userId: null }, prospectId, { kind: "workflow", title: `Started ${w.name}`, link: `/outbound/workflows/${w.id}` });
  return r.id;
}

/** One thing happened to one prospect: move or stop the runs it matters to, then start the workflows that wait for it. */
export async function onWorkflowEvent(e: WorkflowEvent): Promise<{ started: number; stopped: number } | null> {
  const payload = (e.payload ?? {}) as Record<string, unknown>;
  const prospectId = e.entityType === "outbound_prospect" ? e.entityId : typeof payload.prospectId === "string" ? payload.prospectId : null;
  if (!prospectId) return null;
  const at = new Date(e.occurredAt);
  const org = e.organizationId;
  const moved: string[] = [];
  const res = await withSystemTenant({ organizationId: org, userId: null }, async (tx) => {
    if (!(await liveAgency(tx, org))) return null;
    const [p] = await tx.select().from(P).where(and(eq(P.id, prospectId), eq(P.organizationId, org)));
    if (!p) return null;

    let stopped = 0;
    // Reaching them by phone counts as an answer too: nobody wants the "tried to call you" email after a talk.
    const spoke = e.type === "outbound.call_logged" && (isConnect(String(payload.outcome)) || payload.outcome === "wrong_number");
    const reply = e.type === "outbound.replied";
    const ends = reply || spoke || e.type === "outbound.booked";
    // A reply, a call or a booking can end a run that isn't waiting for anything, and anything can move one ahead.
    const live = await tx.select({ r: R, onReply: W.stopOnReply, onBooked: W.stopOnBooked }).from(R).innerJoin(W, eq(W.id, R.workflowId)).where(and(eq(R.organizationId, org), eq(R.prospectId, p.id), eq(R.status, "active"), lte(R.createdAt, at))).for("update", { of: R });
    for (const { r, onReply, onBooked } of live) {
      // First, because the place to skip to comes further down than whatever they're waiting for.
      const goal = goalFor(r.steps, r.stepId, e.type, payload);
      if (goal) {
        // What it still had waiting to go out was written for somebody who hadn't done this yet.
        await tx.update(M).set({ status: "canceled", error: "They skipped ahead in the workflow" }).where(and(eq(M.organizationId, org), eq(M.runId, r.id), eq(M.status, "scheduled")));
        await tx.update(R).set({ stepId: after(r.steps, goal.id), waiting: false, attempts: 0, dueAt: at, log: wrote(r.log, `Skipped ahead: ${TRIGGER_INFO[goal.on.type].label}`) }).where(eq(R.id, r.id));
        moved.push(r.id);
        continue;
      }
      const s = r.stepId ? findStep(r.steps, r.stepId) : null;
      // Somebody waiting for exactly this goes on, also when it would otherwise take them out.
      const here = !r.waiting || !s ? null : s.type === "wait_reply" && reply ? "They replied" : s.type === "until" && triggerMatches({ ...s.on, rules: [] }, e.type, payload) ? `It happened: ${TRIGGER_INFO[s.on.type].label}` : null;
      if (here && s && branches(s)) {
        const next = enter(r.steps, s, true);
        await tx.update(R).set({ stepId: next, waiting: false, dueAt: at, log: wrote(r.log, here) }).where(eq(R.id, r.id));
        moved.push(r.id);
        continue;
      }
      if (ends && (e.type === "outbound.booked" ? onBooked : onReply)) stopped += await endRuns(tx, org, eq(R.id, r.id), reply ? "They replied" : spoke ? "You reached them by phone" : "They booked a meeting");
    }

    let started = 0;
    if (!p.dnc) {
      for (const w of await tx.select().from(W).where(and(eq(W.organizationId, org), sql`${W.enabledAt} <= ${at.toISOString()}`)).orderBy(asc(W.createdAt))) {
        if (!triggerMatches(w.trigger, e.type, payload) || !(await fits(tx, org, p.id, w.trigger.rules))) continue;
        const r = await begin(tx, w, p.id, { eventId: e.id, startedBy: e.actorUserId });
        if (!r) continue;
        moved.push(r);
        started++;
      }
    }
    return { started, stopped };
  });
  const { deliverMessage } = await import("./messages");
  for (const id of moved) for (const m of await advanceRun(id)) await deliverMessage(m);
  return res;
}

/** People a timed workflow takes in per round. The rest follow in the next one, a minute later. */
const TIMED_BATCH = 200;
/** A date is still acted on this many days later, in case the timer was down or somebody only just filled it in. */
const CATCH_UP = 2;
/** The hour, on the business's clock, from which dates count. */
const DATE_HOUR = 9;

/**
 * Starts the workflows nothing happens for: a deal that sits still and a date that comes up. Only counts what comes due
 * after the workflow was turned on, so turning one on never sets off years of old deals.
 */
export async function startTimed(now = new Date()): Promise<number> {
  const all = await systemDb().select({ id: W.id, org: W.organizationId }).from(W).where(and(lte(W.enabledAt, now), inArray(sql`${W.trigger}->>'type'`, [...TIMED]))).orderBy(asc(W.createdAt)).limit(500);
  const stopAt = Date.now() + 10_000;
  let started = 0;
  for (const { id, org } of all) {
    if (Date.now() > stopAt) break;
    try {
      started += await withSystemTenant({ organizationId: org, userId: null }, async (tx) => {
        const o = await liveAgency(tx, org);
        // One worker at a time, so two timers can't both find the same person.
        const [w] = o ? await tx.select().from(W).where(and(eq(W.id, id), eq(W.organizationId, org))).for("update", { skipLocked: true }) : [];
        if (!w?.enabledAt) return 0;
        let n = 0;
        for (const prospectId of await dueFor(tx, w, w.enabledAt, o!.timezone, now)) if (await begin(tx, w, prospectId, { at: now })) n++;
        return n;
      });
    } catch (e) {
      console.error("timed workflow", id, e);
    }
  }
  return started;
}

/** Who a timed workflow is due for right now. Whoever already went through for the same occasion is left out. */
async function dueFor(tx: Tx, w: Workflow, enabledAt: Date, tz: string, now: Date): Promise<string[]> {
  const D = outboundDeals;
  const t = w.trigger;
  const org = w.organizationId;
  const been = (since: SQL) => notExists(tx.select({ x: sql`1` }).from(R).where(and(eq(R.workflowId, w.id), eq(R.prospectId, P.id), w.again ? or(eq(R.status, "active"), gte(R.createdAt, since)) : undefined)));
  const find = (...conds: (SQL | undefined)[]) => tx.select({ id: P.id }).from(P).where(and(eq(P.organizationId, org), eq(P.dnc, false), ...conds, ...t.rules.map(ruleSql))).orderBy(asc(P.createdAt)).limit(TIMED_BATCH).then((rows) => rows.map((r) => r.id));
  const openDeal = (...conds: (SQL | undefined)[]) => exists(tx.select({ x: sql`1` }).from(D).where(and(eq(D.organizationId, org), eq(D.prospectId, P.id), eq(D.status, "open"), ...conds)));

  if (t.type === "quiet") {
    const days = t.days ?? 0;
    if (days < 1 || (t.value && !z.uuid().safeParse(t.value).success)) return [];
    const quietSince = sql`${D.stageChangedAt} + make_interval(days => ${days}::int)`;
    return find(openDeal(t.value ? eq(D.stageId, t.value) : undefined, sql`${quietSince} <= ${now.toISOString()}`, sql`${quietSince} >= ${enabledAt.toISOString()}`, been(quietSince)));
  }

  const local = zoned(now, tz);
  if (!t.value || local.getHours() < DATE_HOUR || (t.value !== CLOSE_DATE && !(await dateField(tx, org, t.value)))) return [];
  const out = new Set<string>();
  for (let back = 0; back <= CATCH_UP; back++) {
    const due = startOfDay(addDays(local, -back));
    if (due < startOfDay(zoned(enabledAt, tz))) break;
    const { on, monthDays } = datesFor(t, due);
    const since = been(sql`${due.toISOString()}::timestamptz`);
    const saved = sql`${P.custom}->>${t.value}`;
    const hit = t.value === CLOSE_DATE ? openDeal(eq(D.expectedClose, on)) : monthDays ? and(sql`${saved} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`, inArray(sql`right(${saved}, 5)`, monthDays), sql`left(${saved}, 4) <= ${on.slice(0, 4)}`) : sql`${saved} = ${on}`;
    for (const x of await find(hit, since)) out.add(x);
  }
  return [...out];
}

// ---- Moving along ----

const wrote = (log: Run["log"], text: string) => [...log, { at: new Date().toISOString(), text: text.slice(0, 200) }].slice(-100);

/** In `attempts`: waiting for its turn to have a website opened. */
const PARKED = -1;

/** Does this run's steps until it has to wait or it ends. Returns the messages it wrote that can go out now. */
export async function advanceRun(runId: string, now = new Date(), deep = 0): Promise<string[]> {
  const db = systemDb();
  const [head] = await db.select({ org: R.organizationId }).from(R).where(eq(R.id, runId));
  if (!head) return [];
  const alerts: { userId: string; title: string; body: string; link: string }[] = [];
  const sent: string[] = [];
  const apps: AppSend[] = [];
  const next: string[] = [];
  try {
    await withSystemTenant({ organizationId: head.org, userId: null }, async (tx) => {
      const [run] = await tx.select().from(R).where(and(eq(R.id, runId), eq(R.status, "active"), lte(R.dueAt, now))).for("update", { skipLocked: true });
      if (!run) return;
      const [w] = await tx.select().from(W).where(eq(W.id, run.workflowId));
      const org = await liveAgency(tx, run.organizationId);
      let { stepId, waiting, log } = run;
      const say = (text: string) => void (log = wrote(log, text));
      const end = (status: string, detail: string | null) => tx.update(R).set({ stepId, waiting: false, log, status, detail, endedAt: new Date() }).where(eq(R.id, run.id));
      if (!w || !org) return void (await end("stopped", "The business is closed"));
      for (let i = 0; i <= MAX_STEPS; i++) {
        const s = stepId ? findStep(run.steps, stepId) : null;
        if (!s) return void (await end("done", null));
        const [p] = await tx.select().from(P).where(and(eq(P.id, run.prospectId), eq(P.organizationId, run.organizationId)));
        if (!p) return;
        if (p.dnc) return void (await endRuns(tx, run.organizationId, eq(R.id, run.id), "Marked do not call"));
        if (s.type === "wait" || s.type === "wait_reply" || s.type === "until") {
          if (!waiting) {
            await tx.update(R).set({ stepId: s.id, waiting: true, log, attempts: 0, dueAt: new Date(now.getTime() + s.minutes * 60_000) }).where(eq(R.id, run.id));
            return;
          }
          waiting = false;
          if (s.type === "wait_reply") say(`No reply after ${waitLabel(s.minutes)}`);
          if (s.type === "until") say(`Didn't happen in ${waitLabel(s.minutes)}: ${TRIGGER_INFO[s.on.type].label}`);
          stepId = s.type === "wait" ? after(run.steps, s.id) : enter(run.steps, s, false);
          continue;
        }
        if (s.type === "window") {
          const at = goodTime(s, p.timezone ?? org.timezone, now);
          if (at > now) {
            await tx.update(R).set({ stepId: s.id, waiting: true, log, attempts: 0, dueAt: at }).where(eq(R.id, run.id));
            return;
          }
          waiting = false;
          stepId = after(run.steps, s.id);
          continue;
        }
        if (s.type === "report") {
          const had = await freshReport(tx, p);
          if (!had && p.website && (!waiting || run.attempts === PARKED)) {
            // Opening a website can take seconds, and events for every business are handled one after another. So the run
            // is parked here, and openParkedSites takes it from there.
            await tx.update(R).set({ stepId: s.id, waiting: true, log, attempts: PARKED, dueAt: now }).where(eq(R.id, run.id));
            return;
          }
          waiting = false;
          say(had ? "Website report ready" : p.website ? "Their website couldn't be checked" : "No website to check");
          stepId = after(run.steps, s.id);
          continue;
        }
        if (s.type === "goal") {
          if (s.miss === "stop") return void (await end("done", `Got to the end without: ${TRIGGER_INFO[s.on.type].label}`));
          stepId = after(run.steps, s.id);
          continue;
        }
        if (s.type === "stop") return void (await end("done", null));
        if (s.type === "if") {
          const yes = await fits(tx, run.organizationId, p.id, s.rules);
          say(yes ? "Checked: yes" : "Checked: no");
          stepId = enter(run.steps, s, yes);
          continue;
        }
        if (s.type === "split") {
          const first = randomInt(100) < s.percent;
          say(first ? "Went with group A" : "Went with group B");
          stepId = enter(run.steps, s, first);
          continue;
        }
        try {
          // Its own savepoint: a step that can't be done is noted and skipped, and the rest carries on.
          say(await tx.transaction((sub) => doStep(sub, s, { run, workflow: w, p, now, alerts, sent, apps, next })));
        } catch (e) {
          if (!(e instanceof DomainError)) throw e;
          say(`${STEP_INFO[s.type].label}: skipped. ${e.message}`);
        }
        stepId = after(run.steps, s.id);
      }
      await end("failed", "It went round in circles");
    });
  } catch (e) {
    console.error("workflow run", runId, e);
    sent.length = alerts.length = apps.length = next.length = 0;
    const [r] = await db.update(R).set({ attempts: sql`${R.attempts} + 1`, dueAt: new Date(now.getTime() + 5 * 60_000) }).where(and(eq(R.id, runId), eq(R.status, "active"))).returning({ attempts: R.attempts });
    if (r && r.attempts >= 5) await db.update(R).set({ status: "failed", detail: "Something went wrong with this step", endedAt: new Date() }).where(eq(R.id, runId));
  }
  for (const a of alerts) await notifyUser(head.org, a.userId, { type: "outbound.workflow", title: a.title, body: a.body, link: a.link }).catch((e) => console.error(e));
  // Sent only once the step is saved, so a second try never sends somebody twice.
  for (const a of apps) {
    const problem = await sendToApp(head.org, a).catch((e) => (console.error("workflow app", e), "Something went wrong on the way."));
    if (problem) await db.update(R).set({ log: sql`${R.log} || ${JSON.stringify(wrote([], `Sending to ${a.name} didn't work. ${problem}`))}::jsonb` }).where(eq(R.id, runId));
  }
  // Workflows that start each other go a few deep right now. Anything past that waits for the timer.
  if (deep < 3) for (const id of next) sent.push(...(await advanceRun(id, now, deep + 1)));
  return sent;
}

type StepCtx = { run: Run; workflow: Workflow; p: Prospect; now: Date; alerts: { userId: string; title: string; body: string; link: string }[]; sent: string[]; apps: AppSend[]; /** Runs of other workflows this one started. */ next: string[] };

/** Does one step and says what it did. */
async function doStep(tx: Tx, s: Exclude<Step, { type: "wait" | "window" | "wait_reply" | "until" | "goal" | "if" | "split" | "report" | "stop" }>, { run, workflow, p, now, alerts, sent, apps, next }: StepCtx): Promise<string> {
  const org = run.organizationId;
  /** The person it's for: the one chosen, else whoever owns the prospect, else whoever made the workflow, as long as they still work here. */
  const who = async (chosen = "") => {
    const ids = [chosen, p.ownerId, workflow.createdBy].filter((x): x is string => !!x);
    const here = new Set(ids.length ? (await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, org), eq(memberships.status, "active"), inArray(memberships.userId, ids)))).map((m) => m.id) : []);
    return ids.find((x) => here.has(x)) ?? null;
  };
  const ctx = visitorCtx(tx, org, null);
  const link = `/outbound/prospects/${p.id}`;
  switch (s.type) {
    case "text":
    case "email": {
      const channel = s.type === "text" ? "sms" : "email";
      const r = await queueMessage({ tx, actor: { organizationId: org, userId: await who() } }, p, { channel, subject: s.type === "email" ? s.subject : undefined, body: s.body, source: "workflow", runId: run.id, sendAt: now });
      if ("skipped" in r) return `${s.type === "text" ? "Text" : "Email"} not sent. ${r.skipped}`;
      sent.push(r.id);
      return s.type === "text" ? "Text on its way" : `Email on its way: ${s.subject}`;
    }
    case "tag": {
      const add = cleanTag(s.add);
      await changeTags(ctx, p, add ? [add] : [], s.remove ? [s.remove] : []);
      return [add ? `Tagged ${add}` : null, s.remove ? `Removed ${s.remove}` : null].filter(Boolean).join(". ");
    }
    case "points": {
      const score = await changeScore(ctx, p.id, s.n);
      return `Score ${s.n > 0 ? "up" : "down"} ${Math.abs(s.n)}, now ${score}`;
    }
    case "deal": {
      const stage = await stageOf(tx, org, s.stageId);
      const [d] = await tx.select().from(outboundDeals).where(and(eq(outboundDeals.organizationId, org), eq(outboundDeals.prospectId, p.id), eq(outboundDeals.pipelineId, stage.pipelineId), eq(outboundDeals.status, "open"))).orderBy(desc(outboundDeals.createdAt)).limit(1);
      if (d) await moveDealTx(ctx, d, { stageId: stage.id });
      else await insertDeal(ctx, { prospectId: p.id, pipelineId: stage.pipelineId, stageId: stage.id, ownerId: await who() });
      return d ? `Deal moved to ${stage.name}` : `Deal added in ${stage.name}`;
    }
    case "close": {
      const [d] = await tx.select().from(outboundDeals).where(and(eq(outboundDeals.organizationId, org), eq(outboundDeals.prospectId, p.id), eq(outboundDeals.status, "open"))).orderBy(desc(outboundDeals.createdAt)).limit(1);
      if (!d) return "No open deal to close";
      await moveDealTx(ctx, d, { status: s.status, lostReason: s.status === "lost" ? s.reason || null : null });
      return s.status === "won" ? "Deal marked won" : "Deal marked lost";
    }
    case "field": {
      // Read again under a lock, so a detail somebody is saving at this moment isn't put back.
      const [fresh] = await tx.select({ custom: P.custom }).from(P).where(eq(P.id, p.id)).for("update");
      const { set, said } = await filledIn(tx, org, fresh?.custom ?? p.custom, s, now);
      await tx.update(P).set(set).where(eq(P.id, p.id));
      await detailsChanged(ctx, p.id, { ...p, custom: fresh?.custom ?? p.custom }, set);
      return said;
    }
    case "flow": {
      const w = await otherWorkflow(tx, org, s.workflowId);
      if (w.id === workflow.id) return "Already in this workflow";
      if (s.leave) return (await endRuns(tx, org, and(eq(R.workflowId, w.id), eq(R.prospectId, p.id), eq(R.status, "active")), `Taken out by ${workflow.name}`)) ? `Taken out of ${w.name}` : `Wasn't in ${w.name}`;
      if (!w.enabledAt) return `Not started. ${w.name} is off`;
      const started = await begin(tx, w, p.id, { at: now });
      if (started) next.push(started);
      return started ? `Started ${w.name}` : `Not started. They've already been through ${w.name}`;
    }
    case "owner": {
      if (s.free && p.ownerId) return "Kept their owner";
      const to = await takeTurn(tx, org, { workflowId: workflow.id, stepId: s.id }, s.userIds);
      if (!to) return "Not given to anybody. Nobody chosen for this works here any more";
      await giveTo(tx, org, [p.id], to.id);
      return `Given to ${to.name}`;
    }
    case "unown":
      if (!p.ownerId) return "They had no owner";
      await giveTo(tx, org, [p.id], null);
      return "Taken off their owner";
    case "dnd":
      await tx.update(P).set({ ...(s.channel !== "sms" ? { dndEmail: true } : {}), ...(s.channel !== "email" ? { dndSms: true } : {}) }).where(eq(P.id, p.id));
      return `${s.channel === "both" ? "Emails and texts" : s.channel === "email" ? "Emails" : "Texts"} to them are stopped`;
    case "meeting": {
      const title = await markLastMeeting(ctx, p.id, s.status, now);
      return title ? `${title} marked ${s.status === "done" ? "as showed up" : "as missed"}` : "No meeting to mark";
    }
    case "proposal":
      return proposalFromTemplate({ ...ctx, actor: { organizationId: org, userId: await who() } }, await orgOf(tx, org), p, s, now);
    case "pay": {
      const r = await requestFromWorkflow(ctx, p.id, { what: s.what, cents: payCents(s), taxable: s.taxable });
      return r ? `Asked for ${formatMoney(r.totalCents, r.currency)}: ${r.what}` : `Not asked again. They still have a request for ${s.what}`;
    }
    case "course": {
      const c = await courseOf(tx, org, s.courseId);
      if (s.leave) return (await endPlace(tx, c, p.id)) ? `Their place in ${c.title} ended` : `Had no place in ${c.title}`;
      return (await givePlace(tx, c, p)) ? `Given a place in ${c.title}` : `Had a place in ${c.title} already`;
    }
    case "list":
      await assertList(tx, { organizationId: org }, s.listId);
      await tx.update(P).set({ listId: s.listId }).where(eq(P.id, p.id));
      return "Moved to the call list";
    case "todo":
      await tx.insert(tasks).values({ organizationId: org, title: s.title, dueAt: new Date(now.getTime() + s.hours * 3600_000), assigneeId: await who(s.userId), entityType: "outbound_prospect", entityId: p.id, createdBy: workflow.createdBy });
      return `To-do added: ${s.title}`;
    case "call_back":
      if (!p.phone) return "Not queued for a call. No phone number";
      await tx.update(P).set({ nextCallAt: new Date(now.getTime() + s.hours * 3600_000), ...(p.stage === "lost" ? { stage: "contacted", lostReason: null } : {}) }).where(eq(P.id, p.id));
      return "Put in the call queue";
    case "notify": {
      const userId = await who(s.userId);
      if (!userId) return "Nobody to alert";
      alerts.push({ userId, title: s.title, body: `${p.company}. From the workflow "${workflow.name}".`, link });
      return `Alert sent: ${s.title}`;
    }
    case "note":
      await tx.insert(outboundNotes).values({ organizationId: org, prospectId: p.id, body: s.body, userId: null });
      return "Note added";
    case "ask": {
      if (p.portalOff) return "Nothing asked for. Their client page is off";
      const added = await addRequests(tx, { organizationId: org, userId: null }, p, askedFor(s.what));
      return added.length ? `Asked for ${added.join(", ")}` : "Nothing asked for. They were asked for it already";
    }
    case "app": {
      const a = await outApp(tx, org, s.appId);
      apps.push({ appId: a.id, name: a.name, body: appPayload(p, workflow.name, now) });
      return `Handed to ${a.name}`;
    }
  }
}

/**
 * Opens the websites that runs are parked for, five at a time, and moves those runs along. Returns the messages they
 * wrote that can go out now.
 */
export async function openParkedSites(now = new Date(), stopAt = Date.now() + 20_000): Promise<{ moved: number; sent: string[] }> {
  const db = systemDb();
  const parked = await db.select({ id: R.id }).from(R).where(and(eq(R.status, "active"), lte(R.dueAt, now), eq(R.attempts, PARKED))).orderBy(asc(R.dueAt)).limit(100);
  const out = { moved: 0, sent: [] as string[] };
  for (let i = 0; i < parked.length && Date.now() < stopAt; i += 5) {
    // Taken by one worker only. If it gets cut off, the run carries on without a report five minutes later.
    const mine = await db.update(R).set({ attempts: 0, dueAt: new Date(now.getTime() + 5 * 60_000) }).where(and(inArray(R.id, parked.slice(i, i + 5).map((r) => r.id)), eq(R.status, "active"), eq(R.attempts, PARKED))).returning({ id: R.id, org: R.organizationId, prospectId: R.prospectId });
    await Promise.all(mine.map((r) => reportFor(r.org, r.prospectId).catch((e) => console.error("workflow website check", r.id, e))));
    for (const r of mine) {
      await db.update(R).set({ dueAt: now }).where(and(eq(R.id, r.id), eq(R.status, "active"), eq(R.waiting, true)));
      out.sent.push(...(await advanceRun(r.id, now)));
      out.moved++;
    }
  }
  return out;
}

/** Moves every run whose wait is over. Called from the heartbeat, so it keeps an eye on the clock. */
export async function processDueRuns(now = new Date(), limit = 200) {
  const due = await systemDb().select({ id: R.id }).from(R).where(and(eq(R.status, "active"), lte(R.dueAt, now), ne(R.attempts, PARKED))).orderBy(asc(R.dueAt)).limit(limit);
  const stopAt = Date.now() + 20_000;
  let moved = 0;
  for (const d of due) {
    if (Date.now() > stopAt) break;
    await advanceRun(d.id, now);
    moved++;
  }
  // Websites last, so a slow one never holds up anybody else.
  return moved + (await openParkedSites(now, stopAt)).moved;
}

// ---- Reading ----

export const listWorkflows = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const n = (cond: string) => sql<number>`(select count(*)::int from outbound_workflow_runs r where r.workflow_id = "outbound_workflows"."id" and ${sql.raw(cond)})`;
    return tx
      .select({ id: W.id, name: W.name, trigger: W.trigger, steps: W.steps, enabledAt: W.enabledAt, active: n("r.status = 'active'"), started: n("true") })
      .from(W)
      .where(eq(W.organizationId, actor.organizationId))
      .orderBy(sql`${W.enabledAt} is null`, desc(W.createdAt))
      .limit(100);
  });

export const workflowDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const [w] = await tx.select().from(W).where(and(eq(W.id, id), eq(W.organizationId, org)));
    if (!w) throw notFound("Workflow");
    const here = await tx.select({ stepId: R.stepId, n: sql<number>`count(*)::int` }).from(R).where(and(eq(R.workflowId, id), eq(R.organizationId, org), eq(R.status, "active"))).groupBy(R.stepId);
    const runs = await tx
      .select({ id: R.id, prospectId: R.prospectId, company: P.company, status: R.status, waiting: R.waiting, dueAt: R.dueAt, detail: R.detail, log: R.log, createdAt: R.createdAt, endedAt: R.endedAt })
      .from(R)
      .innerJoin(P, eq(P.id, R.prospectId))
      .where(and(eq(R.workflowId, id), eq(R.organizationId, org)))
      .orderBy(sql`${R.status} <> 'active'`, desc(R.createdAt))
      .limit(100);
    return { workflow: w, here: Object.fromEntries(here.filter((h) => h.stepId).map((h) => [h.stepId!, h.n])) as Record<string, number>, runs };
  });

/** What a prospect is in now, and the last few they went through. */
export const prospectRuns = (tx: Tx, organizationId: string, prospectId: string) =>
  tx
    .select({ id: R.id, workflowId: R.workflowId, name: W.name, status: R.status, waiting: R.waiting, dueAt: R.dueAt, detail: R.detail, createdAt: R.createdAt })
    .from(R)
    .innerJoin(W, eq(W.id, R.workflowId))
    .where(and(eq(R.organizationId, organizationId), eq(R.prospectId, prospectId)))
    .orderBy(sql`${R.status} <> 'active'`, desc(R.createdAt))
    .limit(6);
