import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { memberships, outboundDeals, outboundMessages, outboundNotes, outboundProspects, outboundStages, outboundWorkflowRuns, outboundWorkflows, tasks } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { STEP_INFO, after, enter, findStep, flat, stepInput, stepProblem, triggerInput, triggerMatches, waitLabel, workflowProblem, MAX_STEPS, type Step } from "@/lib/outbound-workflows";
import { isConnect } from "@/lib/outbound";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { DomainError, notFound, precondition } from "../_core/errors";
import { notifyUser } from "../notifications";
import { agencyQuery, assertAgency, assertList, assertMember, liveAgency, recordActivity, visitorCtx, type Prospect } from "./gate";
import { changeTags, cleanTag, ruleSql, targetIds, targetInput } from "./contacts";
import { appPayload, outApp, sendToApp, type AppSend } from "./apps";
import { freshReport, reportFor } from "./site-checks";
import { insertDeal, moveDealTx } from "./deals";
import { assertAddress, checkWords, orgOf, queueMessage } from "./messages";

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

/** Everything a step points at must belong to this business. */
async function assertRefs(tx: Tx, actor: Pick<Actor, "organizationId">, steps: Step[]) {
  for (const s of flat(steps)) {
    if (s.type === "owner" || s.type === "todo" || s.type === "notify") await assertMember(tx, actor, s.userId);
    else if (s.type === "list") await assertList(tx, actor, s.listId);
    else if (s.type === "app" && s.appId) await outApp(tx, actor.organizationId, s.appId);
    else if (s.type === "deal" && s.stageId) await stageOf(tx, actor.organizationId, s.stageId);
    else if ((s.type === "text" || s.type === "email") && !stepProblem(s)) await checkWords(tx, actor.organizationId, s.type === "text" ? { channel: "sms", body: s.body } : { channel: "email", subject: s.subject, body: s.body });
  }
}

async function stageOf(tx: Tx, organizationId: string, id: string) {
  const [s] = await tx.select().from(outboundStages).where(and(eq(outboundStages.id, id), eq(outboundStages.organizationId, organizationId)));
  if (!s) throw notFound("Stage");
  return s;
}

async function getWorkflowRow(tx: Tx, organizationId: string, id: string): Promise<Workflow> {
  const [w] = await tx.select().from(W).where(and(eq(W.id, id), eq(W.organizationId, organizationId))).for("update");
  if (!w) throw notFound("Workflow");
  return w;
}

async function assertReady(tx: Tx, organizationId: string, steps: Step[]) {
  const problem = workflowProblem(steps);
  if (problem) throw precondition(`${problem}.`);
  if (flat(steps).some((s) => s.type === "email")) assertAddress(await orgOf(tx, organizationId));
}

export const saveWorkflow = defineCommand({
  name: "outbound.saveWorkflow",
  permission: "leads.edit",
  input: workflowInput,
  run: async ({ tx, actor }, { id, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    await assertRefs(tx, actor, v.steps);
    if (id) {
      const w = await getWorkflowRow(tx, org, id);
      if (w.enabledAt) await assertReady(tx, org, v.steps);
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
    const w = await getWorkflowRow(tx, actor.organizationId, id);
    if (on === !!w.enabledAt) return { stopped: 0 };
    if (on) {
      await assertRefs(tx, actor, w.steps);
      await assertReady(tx, actor.organizationId, w.steps);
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
  input: z.object({ workflowId: z.uuid(), target: targetInput }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const w = await getWorkflowRow(tx, actor.organizationId, v.workflowId);
    if (!w.enabledAt) throw precondition("Turn the workflow on first.");
    const ids = await targetIds(tx, actor.organizationId, v.target);
    let added = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const open = await tx
        .select({ id: P.id })
        .from(P)
        .where(and(eq(P.organizationId, actor.organizationId), inArray(P.id, ids.slice(i, i + 500)), eq(P.dnc, false), sql`not exists (select 1 from outbound_workflow_runs r where r.workflow_id = ${w.id} and r.prospect_id = "outbound_prospects"."id" ${w.again ? sql`and r.status = 'active'` : sql``})`));
      if (!open.length) continue;
      const rows = await tx.insert(R).values(open.map((p) => ({ organizationId: actor.organizationId, workflowId: w.id, prospectId: p.id, steps: w.steps, stepId: w.steps[0].id, startedBy: actor.userId }))).onConflictDoNothing().returning({ prospectId: R.prospectId });
      for (const r of rows) await recordActivity(tx, actor, r.prospectId, { kind: "workflow", title: `Added to ${w.name}`, link: `/outbound/workflows/${w.id}` });
      added += rows.length;
    }
    return { added, skipped: ids.length - added };
  },
});

// ---- Starting ----

export type WorkflowEvent = { id: string; organizationId: string; type: string; entityType: string | null; entityId: string | null; payload: unknown; actorUserId: string | null; occurredAt: Date | string };

const fits = async (tx: Tx, organizationId: string, prospectId: string, rules: Workflow["trigger"]["rules"]) =>
  !rules.length || (await tx.select({ id: P.id }).from(P).where(and(eq(P.organizationId, organizationId), eq(P.id, prospectId), ...rules.map(ruleSql)))).length > 0;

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
    if (e.type === "outbound.replied" || e.type === "outbound.booked" || spoke) {
      const reply = e.type === "outbound.replied";
      const live = await tx.select({ r: R, onReply: W.stopOnReply, onBooked: W.stopOnBooked }).from(R).innerJoin(W, eq(W.id, R.workflowId)).where(and(eq(R.organizationId, org), eq(R.prospectId, p.id), eq(R.status, "active"), lte(R.createdAt, at))).for("update", { of: R });
      for (const { r, onReply, onBooked } of live) {
        const s = r.stepId ? findStep(r.steps, r.stepId) : null;
        if (reply && r.waiting && s?.type === "wait_reply") {
          const next = enter(r.steps, s, true);
          await tx.update(R).set({ stepId: next, waiting: false, dueAt: at, log: wrote(r.log, "They replied") }).where(eq(R.id, r.id));
          moved.push(r.id);
        } else if (e.type === "outbound.booked" ? onBooked : onReply) stopped += await endRuns(tx, org, eq(R.id, r.id), reply ? "They replied" : spoke ? "You reached them by phone" : "They booked a meeting");
      }
    }

    let started = 0;
    if (!p.dnc) {
      for (const w of await tx.select().from(W).where(and(eq(W.organizationId, org), sql`${W.enabledAt} <= ${at.toISOString()}`)).orderBy(asc(W.createdAt))) {
        if (!triggerMatches(w.trigger, e.type, payload) || !w.steps.length || !(await fits(tx, org, p.id, w.trigger.rules))) continue;
        const past = await tx.select({ status: R.status, createdAt: R.createdAt }).from(R).where(and(eq(R.workflowId, w.id), eq(R.prospectId, p.id)));
        if (past.some((r) => r.status === "active") || (past.length && !w.again) || past.filter((r) => r.createdAt.getTime() > Date.now() - 86400_000).length >= STARTS_PER_DAY) continue;
        const [r] = await tx.insert(R).values({ organizationId: org, workflowId: w.id, prospectId: p.id, steps: w.steps, stepId: w.steps[0].id, eventId: e.id, startedBy: e.actorUserId }).onConflictDoNothing().returning({ id: R.id });
        if (!r) continue;
        await recordActivity(tx, { organizationId: org, userId: null }, p.id, { kind: "workflow", title: `Started ${w.name}`, link: `/outbound/workflows/${w.id}` });
        moved.push(r.id);
        started++;
      }
    }
    return { started, stopped };
  });
  const { deliverMessage } = await import("./messages");
  for (const id of moved) for (const m of await advanceRun(id)) await deliverMessage(m);
  return res;
}

// ---- Moving along ----

const wrote = (log: Run["log"], text: string) => [...log, { at: new Date().toISOString(), text: text.slice(0, 200) }].slice(-100);

/** In `attempts`: waiting for its turn to have a website opened. */
const PARKED = -1;

/** Does this run's steps until it has to wait or it ends. Returns the messages it wrote that can go out now. */
export async function advanceRun(runId: string, now = new Date()): Promise<string[]> {
  const db = systemDb();
  const [head] = await db.select({ org: R.organizationId }).from(R).where(eq(R.id, runId));
  if (!head) return [];
  const alerts: { userId: string; title: string; body: string; link: string }[] = [];
  const sent: string[] = [];
  const apps: AppSend[] = [];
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
        if (s.type === "wait" || s.type === "wait_reply") {
          if (!waiting) {
            await tx.update(R).set({ stepId: s.id, waiting: true, log, attempts: 0, dueAt: new Date(now.getTime() + s.minutes * 60_000) }).where(eq(R.id, run.id));
            return;
          }
          waiting = false;
          if (s.type === "wait_reply") say(`No reply after ${waitLabel(s.minutes)}`);
          stepId = s.type === "wait" ? after(run.steps, s.id) : enter(run.steps, s, false);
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
        if (s.type === "stop") return void (await end("done", null));
        if (s.type === "if") {
          const yes = await fits(tx, run.organizationId, p.id, s.rules);
          say(yes ? "Checked: yes" : "Checked: no");
          stepId = enter(run.steps, s, yes);
          continue;
        }
        try {
          // Its own savepoint: a step that can't be done is noted and skipped, and the rest carries on.
          say(await tx.transaction((sub) => doStep(sub, s, { run, workflow: w, p, now, alerts, sent, apps })));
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
    sent.length = alerts.length = apps.length = 0;
    const [r] = await db.update(R).set({ attempts: sql`${R.attempts} + 1`, dueAt: new Date(now.getTime() + 5 * 60_000) }).where(and(eq(R.id, runId), eq(R.status, "active"))).returning({ attempts: R.attempts });
    if (r && r.attempts >= 5) await db.update(R).set({ status: "failed", detail: "Something went wrong with this step", endedAt: new Date() }).where(eq(R.id, runId));
  }
  for (const a of alerts) await notifyUser(head.org, a.userId, { type: "outbound.workflow", title: a.title, body: a.body, link: a.link }).catch((e) => console.error(e));
  // Sent only once the step is saved, so a second try never sends somebody twice.
  for (const a of apps) {
    const problem = await sendToApp(head.org, a).catch((e) => (console.error("workflow app", e), "Something went wrong on the way."));
    if (problem) await db.update(R).set({ log: sql`${R.log} || ${JSON.stringify(wrote([], `Sending to ${a.name} didn't work. ${problem}`))}::jsonb` }).where(eq(R.id, runId));
  }
  return sent;
}

type StepCtx = { run: Run; workflow: Workflow; p: Prospect; now: Date; alerts: { userId: string; title: string; body: string; link: string }[]; sent: string[]; apps: AppSend[] };

/** Does one step and says what it did. */
async function doStep(tx: Tx, s: Exclude<Step, { type: "wait" | "wait_reply" | "if" | "report" | "stop" }>, { run, workflow, p, now, alerts, sent, apps }: StepCtx): Promise<string> {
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
    case "deal": {
      const stage = await stageOf(tx, org, s.stageId);
      const [d] = await tx.select().from(outboundDeals).where(and(eq(outboundDeals.organizationId, org), eq(outboundDeals.prospectId, p.id), eq(outboundDeals.pipelineId, stage.pipelineId), eq(outboundDeals.status, "open"))).orderBy(desc(outboundDeals.createdAt)).limit(1);
      if (d) await moveDealTx(ctx, d, { stageId: stage.id });
      else await insertDeal(ctx, { prospectId: p.id, pipelineId: stage.pipelineId, stageId: stage.id, ownerId: await who() });
      return d ? `Deal moved to ${stage.name}` : `Deal added in ${stage.name}`;
    }
    case "owner":
      await assertMember(tx, { organizationId: org }, s.userId);
      await tx.update(P).set({ ownerId: s.userId }).where(eq(P.id, p.id));
      return "Owner set";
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
