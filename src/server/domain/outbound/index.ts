import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays, startOfDay, subDays } from "date-fns";
import { and, asc, desc, eq, gte, inArray, isNull, like, lte, ne, or, sql } from "drizzle-orm";
import { outboundCalls, outboundDeals, outboundLists, outboundProposals, outboundProspects, outboundScripts, outboundStages, tasks, user } from "@/server/db/schema";
import { assertTheirs, countingEverybody, defineCommand, query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { moneyInput, optText } from "../_core/schemas";
import { badAddress } from "@/server/integrations/email/problems";
import { normalizePhone } from "@/lib/phone";
import { OUTCOMES, STARTER_SCRIPTS, afterCall, callStats, bestHour, inCallingWindow, isConnect, localHour, timezoneForRegion, type Outcome, type Stage } from "@/lib/outbound";
import { agencyQuery, assertAgency, assertList, detailsChanged, getProspect } from "./gate";
import { prospectDeals, setLifecycle } from "./deals";
import { prospectMeetings } from "./bookings";
import { peopleOf, personByPhone } from "./people";
import { answered, waitingFor } from "./waiting";
import { goalsOf, teamProgress } from "./goals";
import { homeOf, myTodos, nextMeetings } from "./home";
import { prospectFiles } from "./files";
import { portalOf } from "./portal";
import { prospectThread } from "./messages";
import { checkEmailPictures } from "./pictures";
import { prospectRuns } from "./workflows";
import { prospectProposals } from "./proposals";
import { prospectRequests } from "./pay-requests";
import { prospectReport, reportPoints } from "./site-checks";
import { audienceSql, fieldsIn, prospectTasks, timeline, type Audience } from "./contacts";

/**
 * Prospects, calls, lists, scripts and the numbers. Pipelines are in deals.ts and the rest of the contact record in
 * contacts.ts. Calls start only when someone presses Call: through
 * their own phone (a tel: link), or inside Squall (calling.ts).
 */
export * from "./gate";
export * from "./deals";
export * from "./contacts";
export * from "./messages";
export { fixEmails } from "./email-check";
export * from "./files";
export { askForFiles, dropFileRequest } from "./file-requests";
export { confirmContact, replacePortalLink, setPortalOpen, shareFile } from "./portal";
export * from "./people";
export * from "./waiting";
export * from "./goals";
export { saveHome } from "./home";
export { setOwner, setOwnProspectsOnly, whoSeesWhat } from "./sharing";
export * from "./prospect-imports";
export * from "./mail-look";
export { deleteSaved, listSaved, saveSaved } from "./saved";
export * from "./blog";
export * from "./bookings";
export * from "./calendars";
export * from "./workflows";
export * from "./pages";
export { pageNumbers, type PageNumbers } from "./page-numbers";
export { addEmailCopy, addPageImage, deletePictures, listPictures, pageImage, savePicture } from "./pictures";
export * from "./proposals";
export * from "./reports";
export * from "./report-mail";
export * from "./apps";
export * from "./ads";
export * from "./site-checks";
export { checkAddress, recheckSites, removeSite, saveSite, yourAddress, type SiteState, type YourAddress } from "./sites";
export * from "./shop";
export * from "./orders";
export * from "./subscriptions";
export { askToPay, cancelPayRequest, listPayRequests, sendPayRequest, type RequestState } from "./pay-requests";

const phoneField = z
  .string()
  .trim()
  .max(40)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

const prospectFields = {
  company: z.string().trim().min(1, "Enter the business name").max(160),
  contactName: optText(120),
  title: optText(120),
  phone: phoneField,
  email: z.union([z.email("Enter a valid email"), z.literal("")]).optional().nullable().transform((v) => (v ? v.toLowerCase().trim() : null)),
  website: optText(200),
  city: optText(100),
  region: optText(40),
  timezone: optText(60),
  niche: optText(80),
  source: optText(80),
  listId: z.union([z.uuid(), z.literal(""), z.null()]).optional().transform((v) => v || null),
  notes: optText(4000),
};

const cleanPhone = (p: string | null) => (p ? normalizePhone(p) : null);

export const addProspect = defineCommand({
  name: "outbound.addProspect",
  permission: "leads.create",
  input: z.object(prospectFields),
  run: async ({ tx, actor, emit }, v) => {
    await assertAgency(tx, actor);
    await assertList(tx, actor, v.listId);
    const phone = cleanPhone(v.phone);
    if (v.phone && !phone) throw precondition("That phone number needs 10 digits.");
    const dup = phone ? await tx.select({ id: outboundProspects.id, company: outboundProspects.company }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, actor.organizationId), eq(outboundProspects.phone, phone))) : [];
    const taken = dup[0] ?? (phone ? await personByPhone(tx, actor.organizationId, phone) : null);
    if (taken) {
      await assertTheirs(tx, actor, taken.id, "Somebody on your team already has that number.");
      throw precondition(`${taken.company} already has that number.`);
    }
    const [row] = await tx
      .insert(outboundProspects)
      .values({ organizationId: actor.organizationId, ...v, phone, timezone: v.timezone ?? timezoneForRegion(v.region), ownerId: actor.userId })
      .returning({ id: outboundProspects.id });
    await emit({ type: "outbound.prospect_added", entityType: "outbound_prospect", entityId: row.id, payload: { source: "manual" } });
    return row;
  },
});

export const updateProspect = defineCommand({
  name: "outbound.updateProspect",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), ...prospectFields }),
  run: async ({ tx, actor, emit }, { id, source, ...v }) => {
    await assertAgency(tx, actor);
    await assertList(tx, actor, v.listId);
    const phone = cleanPhone(v.phone);
    if (v.phone && !phone) throw precondition("That phone number needs 10 digits.");
    const [was] = await tx.select({ city: outboundProspects.city, niche: outboundProspects.niche }).from(outboundProspects).where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId))).for("update");
    const res = await tx
      .update(outboundProspects)
      // The form doesn't show where they came from, so leaving it out must not wipe it.
      .set({ ...v, ...(source ? { source } : {}), phone, timezone: v.timezone ?? timezoneForRegion(v.region) })
      .where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId)))
      .returning({ city: outboundProspects.city, niche: outboundProspects.niche });
    if (!was || !res.length) throw notFound("Prospect");
    await detailsChanged({ emit }, id, was, res[0]);
  },
});

export const deleteProspect = defineCommand({
  name: "outbound.deleteProspect",
  permission: "leads.delete",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    // A signed proposal is a record of what was agreed, so it stays. The rest goes with them.
    await tx.delete(outboundProposals).where(and(eq(outboundProposals.prospectId, id), eq(outboundProposals.organizationId, actor.organizationId), ne(outboundProposals.status, "signed")));
    await tx.delete(outboundProspects).where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId)));
  },
});

export const setProspectDnc = defineCommand({
  name: "outbound.setDnc",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), dnc: z.boolean() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const set = v.dnc ? { dnc: true, stage: "lost", lostReason: "Do not call", nextCallAt: null, waitingSince: null } : { dnc: false };
    const res = await tx.update(outboundProspects).set(set).where(and(eq(outboundProspects.id, v.id), eq(outboundProspects.organizationId, actor.organizationId))).returning({ id: outboundProspects.id });
    if (!res.length) throw notFound("Prospect");
  },
});

export const logCall = defineCommand({
  name: "outbound.logCall",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), outcome: z.enum(OUTCOMES), note: optText(2000), callbackAt: z.union([z.string(), z.date(), z.null()]).optional(), setupFee: moneyInput.optional(), monthly: moneyInput.optional() }),
  run: async (ctx, v) => {
    const { tx, actor } = ctx;
    await assertAgency(tx, actor);
    const p = await getProspect(tx, actor, v.prospectId);
    if (p.dnc) throw precondition("This prospect is marked do not call.");
    const now = new Date();
    const cb = v.callbackAt ? new Date(v.callbackAt) : null;
    if (cb && Number.isNaN(cb.getTime())) throw precondition("That callback time isn't valid.");
    if (v.outcome === "callback" && cb && cb.getTime() < now.getTime() - 60_000) throw precondition("Pick a callback time in the future.");
    const attempts = p.attempts + 1;
    const res = afterCall({ outcome: v.outcome as Outcome, stage: p.stage as Stage, attempts, now, callbackAt: cb });
    await tx.insert(outboundCalls).values({ organizationId: actor.organizationId, prospectId: p.id, userId: actor.userId, outcome: v.outcome, note: v.note, callbackAt: v.outcome === "callback" ? res.nextCallAt : null, localHour: localHour(p.timezone, now) });
    const set: Partial<typeof outboundProspects.$inferInsert> = { attempts, lastCalledAt: now, lastOutcome: v.outcome, nextCallAt: res.nextCallAt };
    if (res.dnc) set.dnc = true;
    await tx.update(outboundProspects).set(set).where(eq(outboundProspects.id, p.id));
    if (isConnect(v.outcome)) await answered(tx, actor.organizationId, { prospectId: p.id });
    if (res.stage !== p.stage || v.outcome === "meeting") await setLifecycle(ctx, p.id, res.stage, { setupFeeCents: v.setupFee, monthlyCents: v.monthly, lostReason: res.lostReason });
    await ctx.emit({ type: "outbound.call_logged", entityType: "outbound_prospect", entityId: p.id, payload: { prospectId: p.id, outcome: v.outcome } });
    // A new call replaces any earlier callback reminder for this prospect. Their other to-dos stay.
    await tx
      .update(tasks)
      .set({ completedAt: now, completedBy: actor.userId })
      .where(and(eq(tasks.organizationId, actor.organizationId), eq(tasks.entityType, "outbound_prospect"), eq(tasks.entityId, p.id), like(tasks.sourceKey, "outbound:callback:%"), isNull(tasks.completedAt)));
    if (v.outcome === "callback" && res.nextCallAt) {
      await tx.insert(tasks).values({
        organizationId: actor.organizationId,
        title: `Call back ${p.company}${p.contactName ? ` (${p.contactName})` : ""}`,
        description: v.note,
        dueAt: res.nextCallAt,
        assigneeId: actor.userId,
        entityType: "outbound_prospect",
        entityId: p.id,
        createdBy: actor.userId,
        sourceKey: `outbound:callback:${p.id}:${res.nextCallAt.getTime()}`,
      }).onConflictDoNothing();
    }
    return { stage: res.stage, nextCallAt: res.nextCallAt };
  },
});

// ---- Lists ----

export const createList = defineCommand({
  name: "outbound.createList",
  permission: "leads.create",
  input: z.object({ name: z.string().trim().min(1, "Name the list").max(80), niche: optText(80) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const [row] = await tx.insert(outboundLists).values({ organizationId: actor.organizationId, ...v }).returning({ id: outboundLists.id });
    return row;
  },
});

export const archiveList = defineCommand({
  name: "outbound.archiveList",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.update(outboundLists).set({ archived: true }).where(and(eq(outboundLists.id, id), eq(outboundLists.organizationId, actor.organizationId)));
  },
});

// ---- Scripts ----

export const SCRIPT_KINDS = ["opener", "voicemail", "objection", "email", "text"] as const;

export const saveScript = defineCommand({
  name: "outbound.saveScript",
  permission: "leads.edit",
  input: z.object({ id: z.uuid().optional(), kind: z.enum(SCRIPT_KINDS), title: z.string().trim().min(1, "Give it a title").max(160), body: z.string().trim().max(6000) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (v.kind === "email") await checkEmailPictures(tx, actor.organizationId, v.body);
    if (v.id) {
      const res = await tx.update(outboundScripts).set({ kind: v.kind, title: v.title, body: v.body }).where(and(eq(outboundScripts.id, v.id), eq(outboundScripts.organizationId, actor.organizationId))).returning({ id: outboundScripts.id });
      if (!res.length) throw notFound("Script");
      return res[0];
    }
    const [row] = await tx.insert(outboundScripts).values({ organizationId: actor.organizationId, kind: v.kind, title: v.title, body: v.body }).returning({ id: outboundScripts.id });
    return row;
  },
});

export const deleteScript = defineCommand({
  name: "outbound.deleteScript",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.delete(outboundScripts).where(and(eq(outboundScripts.id, id), eq(outboundScripts.organizationId, actor.organizationId)));
  },
});

// ---- Reads ----

export const listOutboundLists = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) => tx.select().from(outboundLists).where(and(eq(outboundLists.organizationId, actor.organizationId), eq(outboundLists.archived, false))).orderBy(asc(outboundLists.name)));

export const listScripts = (actor: Actor) =>
  query(actor, "leads.view", async (tx) => {
    await assertAgency(tx, actor);
    const where = eq(outboundScripts.organizationId, actor.organizationId);
    const existing = await tx.select().from(outboundScripts).where(where).orderBy(asc(outboundScripts.sortOrder), asc(outboundScripts.createdAt));
    return existing;
  });

export const seedScriptsIfEmpty = defineCommand({
  name: "outbound.seedScripts",
  permission: "leads.edit",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    await assertAgency(tx, actor);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundScripts).where(eq(outboundScripts.organizationId, actor.organizationId));
    if (n > 0) return { added: 0 };
    await tx.insert(outboundScripts).values(STARTER_SCRIPTS.map((s, i) => ({ organizationId: actor.organizationId, ...s, sortOrder: i })));
    return { added: STARTER_SCRIPTS.length };
  },
});

export type ProspectFilter = Audience & { page?: number };
const PAGE = 50;

export const listProspects = (actor: Actor, f: ProspectFilter) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const where = audienceSql(actor.organizationId, f);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundProspects).where(where);
    const rows = await tx.select({ p: outboundProspects, owner: user.name }).from(outboundProspects).leftJoin(user, eq(user.id, outboundProspects.ownerId)).where(where).orderBy(desc(outboundProspects.createdAt), desc(outboundProspects.id)).limit(PAGE).offset(Math.max(0, f.page ?? 0) * PAGE);
    return { rows: rows.map((r) => ({ ...r.p, owner: r.owner })), total: n, pageSize: PAGE };
  });

export const prospectDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const prospect = await getProspect(tx, actor, id);
    const org = actor.organizationId;
    return { prospect, emailProblem: await badAddress(tx, org, prospect.email), files: await prospectFiles(tx, org, id), portal: await portalOf(tx, prospect), people: await peopleOf(tx, org, [id]), messages: await prospectThread(tx, org, id), meetings: await prospectMeetings(tx, org, id), runs: await prospectRuns(tx, org, id), proposals: await prospectProposals(tx, actor, id), payRequests: await prospectRequests(tx, org, id), deals: await prospectDeals(tx, actor, id), timeline: await timeline(tx, org, id), tasks: await prospectTasks(tx, org, id), report: await prospectReport(tx, prospect), fields: await fieldsIn(tx, org) };
  });

/**
 * The next people to call, in order: callbacks that are due, then follow-ups that are due, then people never
 * called. Anyone whose own clock is outside office hours goes behind those whose clock is inside.
 */
export const dialerQueue = (actor: Actor, opts: { listId?: string; limit?: number } = {}) =>
  agencyQuery(actor, "leads.edit", async (tx) => {
    const now = new Date();
    const conds = [
      eq(outboundProspects.organizationId, actor.organizationId),
      eq(outboundProspects.dnc, false),
      inArray(outboundProspects.stage, ["new", "contacted"]),
      sql`${outboundProspects.phone} is not null`,
      or(isNull(outboundProspects.nextCallAt), lte(outboundProspects.nextCallAt, now))!,
    ];
    if (opts.listId) conds.push(eq(outboundProspects.listId, opts.listId));
    const rows = await tx.select().from(outboundProspects).where(and(...conds)).orderBy(asc(outboundProspects.nextCallAt), asc(outboundProspects.createdAt)).limit(300);
    const bucket = (r: (typeof rows)[number]) => (r.nextCallAt && r.lastOutcome === "callback" ? 0 : r.nextCallAt ? 1 : 2);
    const ranked = rows
      .map((r) => ({ r, b: bucket(r), open: inCallingWindow(r.timezone, now) ? 0 : 1 }))
      .sort((a, b) => a.b - b.b || a.open - b.open || (a.r.nextCallAt?.getTime() ?? 0) - (b.r.nextCallAt?.getTime() ?? 0) || a.r.createdAt.getTime() - b.r.createdAt.getTime());
    const top = ranked.slice(0, opts.limit ?? 100);
    const points = await reportPoints(tx, actor.organizationId, top.map((x) => x.r));
    const others = await peopleOf(tx, actor.organizationId, top.map((x) => x.r.id));
    return top.map((x) => ({ ...x.r, others: others.filter((e) => e.prospectId === x.r.id && e.phone && !e.dnc).map((e) => ({ id: e.id, name: e.name, title: e.title, phone: e.phone! })), points: points.get(x.r.id) ?? [], bucket: (x.b === 0 ? "callback" : x.b === 1 ? "follow_up" : "fresh") as "callback" | "follow_up" | "fresh", windowOpen: x.open === 0 }));
  });

export const outboundHome = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const now = new Date();
    const tz = actor.timezone;
    const dayStart = startOfDay(new TZDate(now.getTime(), tz));
    const weekStart = subDays(dayStart, 6);
    // Somebody who only sees their own prospects gets their own calls, also to people who were given to someone else since.
    const byWhom = actor.ownProspectsOnly && actor.userId ? eq(outboundCalls.userId, actor.userId) : undefined;
    const calls = await countingEverybody(tx, actor, async () =>
      tx
        .select({ outcome: outboundCalls.outcome, localHour: outboundCalls.localHour, createdAt: outboundCalls.createdAt })
        .from(outboundCalls)
        .where(and(eq(outboundCalls.organizationId, actor.organizationId), byWhom, gte(outboundCalls.createdAt, subDays(dayStart, 29)))),
    );
    const today = callStats(calls.filter((c) => c.createdAt >= dayStart));
    const week = callStats(calls.filter((c) => c.createdAt >= weekStart));
    const days = Array.from({ length: 7 }, (_, i) => {
      const from = addDays(weekStart, i);
      const to = addDays(from, 1);
      return { day: from, dials: calls.filter((c) => c.createdAt >= from && c.createdAt < to).length };
    });
    const waiting = await waitingFor(tx, actor.organizationId);
    const team = await countingEverybody(tx, actor, () => teamProgress(tx, actor, now));
    // Who a goal can be set for, for somebody who may.
    const goals = can(actor, "leads.edit") && can(actor, "reports.view") ? await goalsOf(tx, actor.organizationId) : null;
    const due = await tx
      .select({ id: outboundProspects.id, company: outboundProspects.company, contactName: outboundProspects.contactName, nextCallAt: outboundProspects.nextCallAt, phone: outboundProspects.phone, lastOutcome: outboundProspects.lastOutcome })
      .from(outboundProspects)
      .where(and(eq(outboundProspects.organizationId, actor.organizationId), eq(outboundProspects.dnc, false), eq(outboundProspects.lastOutcome, "callback"), inArray(outboundProspects.stage, ["new", "contacted"]), sql`${outboundProspects.nextCallAt} is not null`))
      .orderBy(asc(outboundProspects.nextCallAt))
      .limit(12);
    const [pipe] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        ready: sql<number>`count(*) filter (where stage in ('new','contacted') and dnc = false and phone is not null and (next_call_at is null or next_call_at <= now()))::int`,
      })
      .from(outboundProspects)
      .where(eq(outboundProspects.organizationId, actor.organizationId));
    const inMeeting = sql`${outboundDeals.status} = 'open' and ${outboundStages.role} in ('meeting','proposal')`;
    const [money] = await tx
      .select({
        open: sql<number>`count(*) filter (where ${inMeeting})::int`,
        openMonthly: sql<number>`coalesce(sum(${outboundDeals.monthlyCents}) filter (where ${inMeeting}),0)::int`,
        wonCount: sql<number>`count(distinct ${outboundDeals.prospectId}) filter (where ${outboundDeals.status} = 'won')::int`,
        wonMonthly: sql<number>`coalesce(sum(${outboundDeals.monthlyCents}) filter (where ${outboundDeals.status} = 'won'),0)::int`,
        wonSetup: sql<number>`coalesce(sum(${outboundDeals.setupFeeCents}) filter (where ${outboundDeals.status} = 'won'),0)::int`,
      })
      .from(outboundDeals)
      .innerJoin(outboundStages, eq(outboundStages.id, outboundDeals.stageId))
      .where(eq(outboundDeals.organizationId, actor.organizationId));
    const mine = await homeOf(tx, actor);
    const [meetings, todos] = actor.userId ? [await nextMeetings(tx, actor, now), await myTodos(tx, actor)] : [[], []];
    return { mine, meetings, todos, today, week, days, best: bestHour(calls), team, goals, waiting, due, now, pipe: { ...pipe, ...money } };
  });
