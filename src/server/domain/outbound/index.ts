import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays, startOfDay, subDays } from "date-fns";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { organizations, outboundCalls, outboundLists, outboundProspects, outboundScripts, tasks, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { moneyInput, optText } from "../_core/schemas";
import { normalizePhone } from "@/lib/phone";
import { parseCsv } from "@/lib/csv";
import { OUTCOMES, STAGES, STARTER_SCRIPTS, afterCall, callStats, bestHour, inCallingWindow, localHour, readProspectRows, timezoneForRegion, type Outcome, type Stage } from "@/lib/outbound";

/**
 * Outbound calling for an agency that sells by cold call. Two locks guard it: the business must be an outbound
 * agency, and it must be the platform owner's own (billing "exempt"). Hidden menus are not the gate: every command
 * and query in here checks again. Nothing here sends a message to a prospect; calls start when someone taps a
 * tel: link, and email goes out from the owner's own mail app.
 */

export async function assertAgency(tx: Tx, actor: Actor) {
  const [o] = await tx.select({ industries: organizations.industries, billingStatus: organizations.billingStatus }).from(organizations).where(eq(organizations.id, actor.organizationId));
  if (!o || !o.industries.includes("agency") || o.billingStatus !== "exempt") throw notFound("Page");
}

/** Reads inside the gate. */
async function agencyQuery<T>(actor: Actor, perm: "leads.view" | "leads.edit", fn: (tx: Tx) => Promise<T>) {
  return query(actor, perm, async (tx) => {
    await assertAgency(tx, actor);
    return fn(tx);
  });
}

/** Whether this business may use outbound at all (for pages: notFound() when false). */
export async function agencyEnabled(actor: Actor): Promise<boolean> {
  return query(actor, null, async (tx) => {
    try {
      await assertAgency(tx, actor);
      return true;
    } catch {
      return false;
    }
  });
}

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
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const phone = cleanPhone(v.phone);
    if (v.phone && !phone) throw precondition("That phone number needs 10 digits.");
    const dup = phone ? await tx.select({ id: outboundProspects.id, company: outboundProspects.company }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, actor.organizationId), eq(outboundProspects.phone, phone))) : [];
    if (dup.length) throw precondition(`${dup[0].company} already has that number.`);
    const [row] = await tx
      .insert(outboundProspects)
      .values({ organizationId: actor.organizationId, ...v, phone, timezone: v.timezone ?? timezoneForRegion(v.region), ownerId: actor.userId })
      .returning({ id: outboundProspects.id });
    return row;
  },
});

export const updateProspect = defineCommand({
  name: "outbound.updateProspect",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), ...prospectFields }),
  run: async ({ tx, actor }, { id, ...v }) => {
    await assertAgency(tx, actor);
    const phone = cleanPhone(v.phone);
    if (v.phone && !phone) throw precondition("That phone number needs 10 digits.");
    const res = await tx
      .update(outboundProspects)
      .set({ ...v, phone, timezone: v.timezone ?? timezoneForRegion(v.region) })
      .where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId)))
      .returning({ id: outboundProspects.id });
    if (!res.length) throw notFound("Prospect");
  },
});

export const deleteProspect = defineCommand({
  name: "outbound.deleteProspect",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.delete(outboundProspects).where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId)));
  },
});

export const setProspectStage = defineCommand({
  name: "outbound.setStage",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), stage: z.enum(STAGES), setupFee: moneyInput.optional(), monthly: moneyInput.optional(), lostReason: optText(200) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const set: Partial<typeof outboundProspects.$inferInsert> = { stage: v.stage, lostReason: v.stage === "lost" ? v.lostReason ?? "Lost" : null };
    if (v.setupFee !== undefined) set.setupFeeCents = v.setupFee;
    if (v.monthly !== undefined) set.monthlyCents = v.monthly;
    // A deal that's moved on stops being chased by the dialer.
    if (v.stage === "won" || v.stage === "lost" || v.stage === "meeting" || v.stage === "proposal") set.nextCallAt = null;
    const res = await tx.update(outboundProspects).set(set).where(and(eq(outboundProspects.id, v.id), eq(outboundProspects.organizationId, actor.organizationId))).returning({ id: outboundProspects.id });
    if (!res.length) throw notFound("Prospect");
  },
});

export const setProspectDnc = defineCommand({
  name: "outbound.setDnc",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), dnc: z.boolean() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const set = v.dnc ? { dnc: true, stage: "lost", lostReason: "Do not call", nextCallAt: null } : { dnc: false };
    const res = await tx.update(outboundProspects).set(set).where(and(eq(outboundProspects.id, v.id), eq(outboundProspects.organizationId, actor.organizationId))).returning({ id: outboundProspects.id });
    if (!res.length) throw notFound("Prospect");
  },
});

export const importProspects = defineCommand({
  name: "outbound.import",
  permission: "leads.create",
  input: z.object({ csv: z.string().min(1, "Paste or choose a CSV").max(2_000_000), listId: z.union([z.uuid(), z.literal(""), z.null()]).optional().transform((v) => v || null) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const { rows, skipped, missing } = readProspectRows(parseCsv(v.csv));
    if (missing) throw precondition(missing);
    const existing = await tx.select({ phone: outboundProspects.phone }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, actor.organizationId), sql`${outboundProspects.phone} is not null`));
    const seen = new Set(existing.map((e) => e.phone));
    const toAdd: (typeof outboundProspects.$inferInsert)[] = [];
    let duplicates = 0;
    for (const r of rows) {
      const phone = normalizePhone(r.phone);
      if (phone && seen.has(phone)) {
        duplicates++;
        continue;
      }
      if (phone) seen.add(phone);
      toAdd.push({ organizationId: actor.organizationId, listId: v.listId, company: r.company.slice(0, 160), contactName: r.contactName, title: r.title, phone, email: r.email, website: r.website, city: r.city, region: r.region, niche: r.niche, timezone: timezoneForRegion(r.region), source: "CSV import", ownerId: actor.userId });
    }
    for (let i = 0; i < toAdd.length; i += 500) await tx.insert(outboundProspects).values(toAdd.slice(i, i + 500));
    return { added: toAdd.length, duplicates, skipped };
  },
});

export const logCall = defineCommand({
  name: "outbound.logCall",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), outcome: z.enum(OUTCOMES), note: optText(2000), callbackAt: z.union([z.string(), z.date(), z.null()]).optional(), setupFee: moneyInput.optional(), monthly: moneyInput.optional() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const [p] = await tx.select().from(outboundProspects).where(and(eq(outboundProspects.id, v.prospectId), eq(outboundProspects.organizationId, actor.organizationId)));
    if (!p) throw notFound("Prospect");
    if (p.dnc) throw precondition("This prospect is marked do not call.");
    const now = new Date();
    const cb = v.callbackAt ? new Date(v.callbackAt) : null;
    if (cb && Number.isNaN(cb.getTime())) throw precondition("That callback time isn't valid.");
    if (v.outcome === "callback" && cb && cb.getTime() < now.getTime() - 60_000) throw precondition("Pick a callback time in the future.");
    const attempts = p.attempts + 1;
    const res = afterCall({ outcome: v.outcome as Outcome, stage: p.stage as Stage, attempts, now, callbackAt: cb });
    await tx.insert(outboundCalls).values({ organizationId: actor.organizationId, prospectId: p.id, userId: actor.userId, outcome: v.outcome, note: v.note, callbackAt: v.outcome === "callback" ? res.nextCallAt : null, localHour: localHour(p.timezone, now) });
    const set: Partial<typeof outboundProspects.$inferInsert> = { attempts, lastCalledAt: now, lastOutcome: v.outcome, stage: res.stage, lostReason: res.lostReason, nextCallAt: res.nextCallAt };
    if (res.dnc) set.dnc = true;
    if (v.setupFee !== undefined) set.setupFeeCents = v.setupFee;
    if (v.monthly !== undefined) set.monthlyCents = v.monthly;
    await tx.update(outboundProspects).set(set).where(eq(outboundProspects.id, p.id));
    // A new call replaces any earlier callback reminder for this prospect.
    await tx
      .update(tasks)
      .set({ completedAt: now, completedBy: actor.userId })
      .where(and(eq(tasks.organizationId, actor.organizationId), eq(tasks.entityType, "outbound_prospect"), eq(tasks.entityId, p.id), isNull(tasks.completedAt)));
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

export const SCRIPT_KINDS = ["opener", "voicemail", "objection", "email"] as const;

export const saveScript = defineCommand({
  name: "outbound.saveScript",
  permission: "leads.edit",
  input: z.object({ id: z.uuid().optional(), kind: z.enum(SCRIPT_KINDS), title: z.string().trim().min(1, "Give it a title").max(160), body: z.string().trim().max(6000) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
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

export type ProspectFilter = { q?: string; stage?: string; listId?: string; page?: number };
const PAGE = 50;

export const listProspects = (actor: Actor, f: ProspectFilter) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const conds = [eq(outboundProspects.organizationId, actor.organizationId)];
    if (f.stage && (STAGES as readonly string[]).includes(f.stage)) conds.push(eq(outboundProspects.stage, f.stage));
    if (f.listId) conds.push(eq(outboundProspects.listId, f.listId));
    if (f.q?.trim()) {
      const like = `%${f.q.trim().replace(/[%_]/g, "")}%`;
      const digits = f.q.replace(/\D/g, "");
      conds.push(or(ilike(outboundProspects.company, like), ilike(outboundProspects.contactName, like), ilike(outboundProspects.city, like), digits.length >= 4 ? ilike(outboundProspects.phone, `%${digits}%`) : sql`false`)!);
    }
    const where = and(...conds);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundProspects).where(where);
    const rows = await tx.select().from(outboundProspects).where(where).orderBy(desc(outboundProspects.createdAt)).limit(PAGE).offset(Math.max(0, (f.page ?? 0)) * PAGE);
    return { rows, total: n, pageSize: PAGE };
  });

export const prospectDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [p] = await tx.select().from(outboundProspects).where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId)));
    if (!p) throw notFound("Prospect");
    const calls = await tx
      .select({ id: outboundCalls.id, outcome: outboundCalls.outcome, note: outboundCalls.note, callbackAt: outboundCalls.callbackAt, createdAt: outboundCalls.createdAt, who: user.name })
      .from(outboundCalls)
      .leftJoin(user, eq(user.id, outboundCalls.userId))
      .where(eq(outboundCalls.prospectId, p.id))
      .orderBy(desc(outboundCalls.createdAt));
    return { prospect: p, calls };
  });

export const pipelineBoard = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const rows = await tx.select().from(outboundProspects).where(and(eq(outboundProspects.organizationId, actor.organizationId), inArray(outboundProspects.stage, ["contacted", "meeting", "proposal", "won", "lost"]))).orderBy(desc(outboundProspects.updatedAt)).limit(400);
    return rows;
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
    return ranked.slice(0, opts.limit ?? 100).map((x) => ({ ...x.r, bucket: (x.b === 0 ? "callback" : x.b === 1 ? "follow_up" : "fresh") as "callback" | "follow_up" | "fresh", windowOpen: x.open === 0 }));
  });

export const outboundHome = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const now = new Date();
    const tz = actor.timezone;
    const dayStart = startOfDay(new TZDate(now.getTime(), tz));
    const weekStart = subDays(dayStart, 6);
    const calls = await tx
      .select({ outcome: outboundCalls.outcome, localHour: outboundCalls.localHour, createdAt: outboundCalls.createdAt, userId: outboundCalls.userId, who: user.name })
      .from(outboundCalls)
      .leftJoin(user, eq(user.id, outboundCalls.userId))
      .where(and(eq(outboundCalls.organizationId, actor.organizationId), gte(outboundCalls.createdAt, subDays(dayStart, 29))));
    const today = callStats(calls.filter((c) => c.createdAt >= dayStart));
    const week = callStats(calls.filter((c) => c.createdAt >= weekStart));
    const days = Array.from({ length: 7 }, (_, i) => {
      const from = addDays(weekStart, i);
      const to = addDays(from, 1);
      return { day: from, dials: calls.filter((c) => c.createdAt >= from && c.createdAt < to).length };
    });
    const reps = new Map<string, { name: string; dials: number; connects: number; meetings: number }>();
    for (const c of calls.filter((x) => x.createdAt >= weekStart)) {
      const k = c.userId ?? "none";
      const e = reps.get(k) ?? { name: c.who ?? "Someone", dials: 0, connects: 0, meetings: 0 };
      e.dials++;
      if (["callback", "meeting", "not_interested", "dnc"].includes(c.outcome)) e.connects++;
      if (c.outcome === "meeting") e.meetings++;
      reps.set(k, e);
    }
    const due = await tx
      .select({ id: outboundProspects.id, company: outboundProspects.company, contactName: outboundProspects.contactName, nextCallAt: outboundProspects.nextCallAt, phone: outboundProspects.phone, lastOutcome: outboundProspects.lastOutcome })
      .from(outboundProspects)
      .where(and(eq(outboundProspects.organizationId, actor.organizationId), eq(outboundProspects.dnc, false), eq(outboundProspects.lastOutcome, "callback"), inArray(outboundProspects.stage, ["new", "contacted"]), sql`${outboundProspects.nextCallAt} is not null`))
      .orderBy(asc(outboundProspects.nextCallAt))
      .limit(12);
    const [pipe] = await tx
      .select({
        open: sql<number>`count(*) filter (where stage in ('meeting','proposal'))::int`,
        openMonthly: sql<number>`coalesce(sum(monthly_cents) filter (where stage in ('meeting','proposal')),0)::int`,
        wonCount: sql<number>`count(*) filter (where stage = 'won')::int`,
        wonMonthly: sql<number>`coalesce(sum(monthly_cents) filter (where stage = 'won'),0)::int`,
        wonSetup: sql<number>`coalesce(sum(setup_fee_cents) filter (where stage = 'won'),0)::int`,
        total: sql<number>`count(*)::int`,
        ready: sql<number>`count(*) filter (where stage in ('new','contacted') and dnc = false and phone is not null and (next_call_at is null or next_call_at <= now()))::int`,
      })
      .from(outboundProspects)
      .where(eq(outboundProspects.organizationId, actor.organizationId));
    return { today, week, days, best: bestHour(calls), reps: [...reps.values()].sort((a, b) => b.dials - a.dials), due, now, pipe };
  });
