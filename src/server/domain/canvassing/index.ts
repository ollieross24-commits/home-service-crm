import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNull, sql, type AnyColumn } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { addresses, canvassPins, canvassStatuses, canvassVisits, customers, knockSessions, leadSources, leads, memberships, organizations, teamLocations, territories, user } from "@/server/db/schema";
import { notifyUser } from "../notifications";
import { defineCommand, query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { forbidden, invalid, notFound } from "../_core/errors";
import { optEmail, optText } from "../_core/schemas";
import { createLead } from "../leads";
import { SYSTEM_CANVASS_STATUSES, bounds, inPolygon, streetOf } from "@/lib/canvass";
import { sendSms } from "../inbox";

export const DEFAULT_CANVASS_STATUSES = [
  { key: "not_home", label: "Not home", color: "#94a3b8", contact: false, sale: false },
  { key: "come_back", label: "Come back", color: "#f59e0b", contact: true, sale: false },
  { key: "not_interested", label: "Not interested", color: "#ef4444", contact: true, sale: false },
  { key: "interested", label: "Interested", color: "#3b82f6", contact: true, sale: false },
  { key: "quoted", label: "Quoted", color: "#8b5cf6", contact: true, sale: false },
  { key: "sold", label: "Sold", color: "#16a34a", contact: true, sale: true },
  { key: "do_not_knock", label: "Do not knock", color: "#111827", contact: false, sale: false },
  // Set by the system when a lead comes in from a form, call or import, so every lead shows on the map.
  { key: "lead", label: "New lead", color: "#0d9488", contact: false, sale: false },
];

/** Adds any default status the business doesn't have yet (all of them the first time, "New lead" for older accounts). */
export async function ensureStatuses(tx: Tx, organizationId: string) {
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(canvassStatuses).where(eq(canvassStatuses.organizationId, organizationId));
  if (n < DEFAULT_CANVASS_STATUSES.length)
    await tx.insert(canvassStatuses).values(DEFAULT_CANVASS_STATUSES.map((s, i) => ({ organizationId, ...s, sortOrder: i }))).onConflictDoNothing();
}

const LOCATION_FRESH_MIN = 15;

/** Everything the map needs. Team locations only for people allowed to see them, and only if recent. */
export async function canvassMap(actor: Actor) {
  return query(actor, "canvassing.view", async (tx) => {
    await ensureStatuses(tx, actor.organizationId);
    const [statuses, pins, terr] = await Promise.all([
      tx.select().from(canvassStatuses).where(and(eq(canvassStatuses.organizationId, actor.organizationId), eq(canvassStatuses.active, true))).orderBy(asc(canvassStatuses.sortOrder)),
      tx.select({ p: canvassPins, revisitName: user.name }).from(canvassPins).leftJoin(user, eq(user.id, canvassPins.revisitBy)).where(eq(canvassPins.organizationId, actor.organizationId)).limit(5000),
      // Reps see the areas they've been given; managers see them all.
      tx
        .select({ t: territories, assigneeName: user.name })
        .from(territories)
        .leftJoin(user, eq(user.id, territories.assignedTo))
        .where(and(eq(territories.organizationId, actor.organizationId), can(actor, "canvassing.manage") ? undefined : eq(territories.assignedTo, actor.userId!)))
        .orderBy(asc(territories.name)),
    ]);
    const team = can(actor, "canvassing.view_team_location")
      ? await tx
          .select({ userId: teamLocations.userId, name: user.name, lat: teamLocations.lat, lng: teamLocations.lng, recordedAt: teamLocations.recordedAt })
          .from(teamLocations)
          .innerJoin(user, eq(user.id, teamLocations.userId))
          .where(and(eq(teamLocations.organizationId, actor.organizationId), gte(teamLocations.recordedAt, new Date(Date.now() - LOCATION_FRESH_MIN * 60_000))))
      : [];
    return { statuses, pins: pins.map(({ p, revisitName }) => ({ ...p, revisitName })), territories: terr, team };
  });
}

export async function pinHistory(actor: Actor, pinId: string) {
  return query(actor, "canvassing.view", (tx) =>
    tx
      .select({ v: canvassVisits, name: user.name, status: canvassStatuses.label, color: canvassStatuses.color })
      .from(canvassVisits)
      .leftJoin(user, eq(user.id, canvassVisits.userId))
      .leftJoin(canvassStatuses, eq(canvassStatuses.id, canvassVisits.statusId))
      .where(and(eq(canvassVisits.pinId, pinId), eq(canvassVisits.organizationId, actor.organizationId)))
      .orderBy(sql`${canvassVisits.createdAt} desc`)
      .limit(50),
  );
}

const coord = { lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) };

/** "Come back" details: when, who goes, and when they hear about it. */
const revisitInput = z
  .object({
    at: z.iso.datetime({ offset: true }),
    userId: z.uuid().optional().nullable(),
    remind: z.enum(["day_before", "morning"]).default("day_before"),
  })
  .optional()
  .nullable();

async function revisitFields(tx: Tx, actor: Actor, r: z.output<typeof revisitInput>) {
  if (!r) return { revisitAt: null, revisitBy: null, revisitRemindedAt: null };
  const by = r.userId ?? actor.userId;
  if (by && by !== actor.userId) {
    if (!can(actor, "canvassing.manage")) throw forbidden("Only managers can set a come-back for someone else.");
    const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, by), eq(memberships.status, "active")));
    if (!m) throw invalid("That person isn't on the team.");
  }
  return { revisitAt: new Date(r.at), revisitBy: by, revisitRemind: r.remind, revisitRemindedAt: null };
}

async function statusFor(tx: Tx, actor: Actor, statusId: string) {
  const [s] = await tx.select().from(canvassStatuses).where(and(eq(canvassStatuses.id, statusId), eq(canvassStatuses.organizationId, actor.organizationId)));
  if (!s || SYSTEM_CANVASS_STATUSES.includes(s.key)) throw invalid("Choose a status");
  return s;
}

/** A knock inside a territory makes it "worked today", which turns it red for the next 3 months. */
async function markWorked(tx: Tx, organizationId: string, lat: number, lng: number, at: Date) {
  const all = await tx.select({ id: territories.id, polygon: territories.polygon }).from(territories).where(eq(territories.organizationId, organizationId));
  const hit = all.filter((t) => inPolygon(lat, lng, t.polygon)).map((t) => t.id);
  if (hit.length) await tx.update(territories).set({ lastWorkedAt: at }).where(inArray(territories.id, hit));
}

export const dropPin = defineCommand({
  name: "canvass.dropPin",
  permission: "canvassing.view",
  input: z.object({ ...coord, address: optText(200), statusId: z.uuid(), note: optText(1000), revisit: revisitInput }),
  run: async ({ tx, actor, emit }, input) => {
    await statusFor(tx, actor, input.statusId);
    const now = new Date();
    const rv = await revisitFields(tx, actor, input.revisit);
    const [p] = await tx
      .insert(canvassPins)
      .values({ organizationId: actor.organizationId, lat: input.lat, lng: input.lng, address: input.address, statusId: input.statusId, note: input.note, visitCount: 1, lastVisitedAt: now, lastVisitedBy: actor.userId, createdBy: actor.userId, ...rv })
      .returning({ id: canvassPins.id });
    await tx.insert(canvassVisits).values({ organizationId: actor.organizationId, pinId: p.id, userId: actor.userId, statusId: input.statusId, note: input.note, lat: input.lat, lng: input.lng });
    await markWorked(tx, actor.organizationId, input.lat, input.lng, now);
    await emit({ type: "canvass.visit", entityType: "canvass_pin", entityId: p.id, payload: { statusId: input.statusId } });
    return p;
  },
});

export const logVisit = defineCommand({
  name: "canvass.logVisit",
  permission: "canvassing.view",
  input: z.object({ pinId: z.uuid(), statusId: z.uuid(), note: optText(1000), lat: z.coerce.number().optional().nullable(), lng: z.coerce.number().optional().nullable(), revisit: revisitInput }),
  run: async ({ tx, actor, emit }, input) => {
    const [p] = await tx.select().from(canvassPins).where(and(eq(canvassPins.id, input.pinId), eq(canvassPins.organizationId, actor.organizationId)));
    if (!p) throw notFound("Door");
    await statusFor(tx, actor, input.statusId);
    await tx.insert(canvassVisits).values({ organizationId: actor.organizationId, pinId: p.id, userId: actor.userId, statusId: input.statusId, note: input.note, lat: input.lat ?? null, lng: input.lng ?? null });
    await tx
      .update(canvassPins)
      // A new knock settles any come-back that was due; a fresh one can be set with this visit.
      .set({ statusId: input.statusId, visitCount: sql`${canvassPins.visitCount} + 1`, lastVisitedAt: new Date(), lastVisitedBy: actor.userId, ...(input.note ? { note: input.note } : {}), ...(await revisitFields(tx, actor, input.revisit)) })
      .where(eq(canvassPins.id, p.id));
    await markWorked(tx, actor.organizationId, p.lat, p.lng, new Date());
    await emit({ type: "canvass.visit", entityType: "canvass_pin", entityId: p.id, payload: { statusId: input.statusId } });
  },
});

/** Set, move or clear the come-back on a door without logging a knock. */
export const setRevisit = defineCommand({
  name: "canvass.setRevisit",
  permission: "canvassing.view",
  input: z.object({ pinId: z.uuid(), revisit: revisitInput }),
  run: async ({ tx, actor }, input) => {
    const [p] = await tx.select({ id: canvassPins.id, revisitBy: canvassPins.revisitBy }).from(canvassPins).where(and(eq(canvassPins.id, input.pinId), eq(canvassPins.organizationId, actor.organizationId)));
    if (!p) throw notFound("Door");
    if (p.revisitBy && p.revisitBy !== actor.userId && !can(actor, "canvassing.manage")) throw forbidden("This come-back belongs to someone else.");
    await tx.update(canvassPins).set(await revisitFields(tx, actor, input.revisit)).where(eq(canvassPins.id, p.id));
  },
});

/** Come-backs for the signed-in person up to the end of tomorrow, overdue ones first. */
export async function myRevisits(actor: Actor) {
  if (!actor.userId || !can(actor, "canvassing.view")) return [];
  return query(actor, null, (tx) =>
    tx
      .select({ id: canvassPins.id, address: canvassPins.address, note: canvassPins.note, at: canvassPins.revisitAt, lat: canvassPins.lat, lng: canvassPins.lng })
      .from(canvassPins)
      .where(and(eq(canvassPins.organizationId, actor.organizationId), eq(canvassPins.revisitBy, actor.userId!), sql`${canvassPins.revisitAt} < now() + interval '2 days'`))
      .orderBy(asc(canvassPins.revisitAt))
      .limit(30),
  );
}

/**
 * Sends come-back reminders that are due: the day before (from midnight, business time) or the morning of.
 * Runs from the daily job and whenever the map or My day opens, so nothing waits long. Each pin is reminded once.
 */
export async function sendRevisitReminders(organizationId: string) {
  const db = systemDb();
  const [org] = await db.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, organizationId));
  const tz = org?.tz ?? "America/Halifax";
  type Due = { id: string; user_id: string; address: string | null; at: Date | string; local_day: string; today: boolean };
  const due = [...(await db.execute<Due>(sql`
    update canvass_pins set revisit_reminded_at = now()
    where organization_id = ${organizationId} and revisit_at is not null and revisit_by is not null and revisit_reminded_at is null
      and revisit_at > now() - interval '1 day'
      and now() >= (date_trunc('day', revisit_at at time zone ${tz}) - case when revisit_remind = 'morning' then interval '0' else interval '1 day' end) at time zone ${tz}
    returning id, revisit_by as user_id, address, revisit_at as at, to_char(revisit_at at time zone ${tz}, 'Dy, Mon FMDD "at" FMHH12:MI AM') as local_day,
      (revisit_at at time zone ${tz})::date = (now() at time zone ${tz})::date as today`))];
  const byUser = new Map<string, Due[]>();
  for (const r of due) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  for (const [userId, rows] of byUser) {
    const first = rows[0];
    const when = rows.every((r) => r.today) ? "today" : "tomorrow";
    await notifyUser(organizationId, userId, {
      type: "canvass.revisit",
      title: rows.length === 1 ? `Go back to ${first.address ?? "a door"} ${when}` : `${rows.length} doors to go back to ${when}`,
      body: rows.map((r) => `${r.address ?? "Door"}: ${r.local_day}`).slice(0, 8).join("\n"),
      link: rows.length === 1 ? `/canvassing?door=${first.id}` : "/canvassing?revisits=1",
    });
  }
  return due.length;
}

export const updatePin = defineCommand({
  name: "canvass.updatePin",
  permission: "canvassing.view",
  input: z.object({ pinId: z.uuid(), address: optText(200), note: optText(1000) }),
  run: async ({ tx, actor }, input) => {
    const [p] = await tx.update(canvassPins).set({ address: input.address, note: input.note }).where(and(eq(canvassPins.id, input.pinId), eq(canvassPins.organizationId, actor.organizationId))).returning({ id: canvassPins.id });
    if (!p) throw notFound("Door");
  },
});

export const deletePin = defineCommand({
  name: "canvass.deletePin",
  permission: "canvassing.view",
  input: z.object({ pinId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [p] = await tx.select().from(canvassPins).where(and(eq(canvassPins.id, input.pinId), eq(canvassPins.organizationId, actor.organizationId)));
    if (!p) throw notFound("Door");
    if (p.createdBy !== actor.userId && !can(actor, "canvassing.manage")) throw forbidden("Only a manager can remove someone else's door.");
    await tx.delete(canvassPins).where(eq(canvassPins.id, p.id));
  },
});

/** Turns an interested door into a lead (source: Door Knock), linked to the pin. */
export const leadFromPin = defineCommand({
  name: "canvass.leadFromPin",
  permission: "leads.create",
  input: z.object({ pinId: z.uuid(), firstName: optText(80), lastName: optText(80), phone: optText(40), email: optEmail, note: optText(2000) }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [p] = await tx.select().from(canvassPins).where(and(eq(canvassPins.id, input.pinId), eq(canvassPins.organizationId, actor.organizationId)));
    if (!p) throw notFound("Door");
    if (p.leadId) return { id: p.leadId, existing: true };
    if (!input.firstName && !input.lastName && !input.phone && !input.email) throw invalid("Enter a name, phone or email", { firstName: ["Enter a name, phone or email"] });
    const [src] = await tx.select({ id: leadSources.id }).from(leadSources).where(and(eq(leadSources.organizationId, actor.organizationId), eq(leadSources.key, "door_knock")));
    const lead = await createLead.inTx(ctx, { firstName: input.firstName, lastName: input.lastName, phone: input.phone, email: input.email, addressLine1: p.address, lat: p.lat, lng: p.lng, message: input.note, sourceId: src?.id ?? null, allowDuplicate: true } as never);
    await tx.update(canvassPins).set({ leadId: lead.id }).where(eq(canvassPins.id, p.id));
    return { id: lead.id, existing: false };
  },
});

// ---------- Territories ----------

export const saveTerritory = defineCommand({
  name: "canvass.saveTerritory",
  permission: "canvassing.manage",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(60),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#0ea5e9"),
    polygon: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).min(3, "Draw at least 3 points").max(200),
    assignedTo: z.union([z.uuid(), z.literal(""), z.null()]).optional().transform((v) => v || null),
  }),
  run: async ({ tx, actor }, input) => {
    if (input.assignedTo) {
      const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, input.assignedTo), eq(memberships.status, "active")));
      if (!m) throw invalid("Choose an active team member");
    }
    const values = { name: input.name, color: input.color, polygon: input.polygon, assignedTo: input.assignedTo };
    const tell = async (id: string, before: string | null) => {
      if (input.assignedTo && input.assignedTo !== before && input.assignedTo !== actor.userId)
        await notifyUser(actor.organizationId, input.assignedTo, { type: "canvass.territory", title: `You've been given ${input.name}`, body: `${actor.userName} assigned you this area to knock.`, link: `/canvassing?territory=${id}` });
    };
    if (input.id) {
      const [old] = await tx.select({ assignedTo: territories.assignedTo }).from(territories).where(and(eq(territories.id, input.id), eq(territories.organizationId, actor.organizationId)));
      if (!old) throw notFound("Territory");
      await tx.update(territories).set(values).where(eq(territories.id, input.id));
      await tell(input.id, old.assignedTo);
      return { id: input.id };
    }
    const [t] = await tx.insert(territories).values({ organizationId: actor.organizationId, ...values }).returning({ id: territories.id });
    await tell(t.id, null);
    return t;
  },
});

/** "Mark worked today" for an area knocked without logging every door. Managers, or the rep it's assigned to. */
export const markTerritoryWorked = defineCommand({
  name: "canvass.markTerritoryWorked",
  permission: "canvassing.view",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [t] = await tx.select().from(territories).where(and(eq(territories.id, input.id), eq(territories.organizationId, actor.organizationId)));
    if (!t) throw notFound("Territory");
    if (!can(actor, "canvassing.manage") && t.assignedTo !== actor.userId) throw forbidden("Only a manager or the rep it's assigned to can mark it.");
    await tx.update(territories).set({ lastWorkedAt: new Date() }).where(eq(territories.id, t.id));
  },
});

export const deleteTerritory = defineCommand({
  name: "canvass.deleteTerritory",
  permission: "canvassing.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(territories).where(and(eq(territories.id, input.id), eq(territories.organizationId, actor.organizationId)));
  },
});

// ---------- Live location (only while the app is open) ----------

export const shareLocation = defineCommand({
  name: "canvass.shareLocation",
  permission: "canvassing.view",
  input: z.object({ ...coord, accuracy: z.coerce.number().min(0).max(100000).optional().nullable() }),
  run: async ({ tx, actor }, input) => {
    const values = { lat: input.lat, lng: input.lng, accuracy: input.accuracy ?? null, recordedAt: new Date() };
    await tx.insert(teamLocations).values({ organizationId: actor.organizationId, userId: actor.userId!, ...values }).onConflictDoUpdate({ target: [teamLocations.organizationId, teamLocations.userId], set: values });
    // While knocking, keep the trail (about one point a minute, capped so a forgotten session can't grow forever).
    await tx.execute(sql`
      update knock_sessions set path = path || jsonb_build_array(jsonb_build_array(${input.lat}::float8, ${input.lng}::float8, ${Date.now()}::bigint))
      where organization_id = ${actor.organizationId} and user_id = ${actor.userId} and ended_at is null and jsonb_array_length(path) < 720`);
  },
});

export const stopSharingLocation = defineCommand({
  name: "canvass.stopSharing",
  permission: null,
  input: z.object({}),
  run: async ({ tx, actor }) => {
    await tx.delete(teamLocations).where(and(eq(teamLocations.organizationId, actor.organizationId), eq(teamLocations.userId, actor.userId!)));
  },
});

// ---------- Leaderboard ----------

export async function canvassLeaderboard(actor: Actor, since: Date) {
  return query(actor, "canvassing.view", async (tx) => {
    const rows = await tx.execute<{ user_id: string; name: string; doors: number; contacts: number; sales: number; leads: number }>(sql`
      with v as (
        select cv.user_id, count(*)::int as doors,
          count(*) filter (where s.contact)::int as contacts,
          count(*) filter (where s.sale)::int as sales
        from canvass_visits cv left join canvass_statuses s on s.id = cv.status_id
        where cv.organization_id = ${actor.organizationId} and cv.created_at >= ${since.toISOString()}
        group by cv.user_id
      ), l as (
        select p.created_by as user_id, count(*)::int as leads
        from canvass_pins p join leads ld on ld.id = p.lead_id
        where p.organization_id = ${actor.organizationId} and ld.created_at >= ${since.toISOString()}
        group by p.created_by
      )
      select u.id as user_id, u.name, coalesce(v.doors,0) as doors, coalesce(v.contacts,0) as contacts, coalesce(v.sales,0) as sales, coalesce(l.leads,0) as leads
      from v full join l on l.user_id = v.user_id join "user" u on u.id = coalesce(v.user_id, l.user_id)
      order by sales desc, leads desc, doors desc`);
    return rows.map((r) => ({ userId: r.user_id, name: r.name, doors: r.doors, contacts: r.contacts, sales: r.sales, leads: r.leads }));
  });
}

// ---------- Knocking sessions ----------

const MAX_SESSION_H = 12;

export const startKnocking = defineCommand({
  name: "canvass.startKnocking",
  permission: "canvassing.view",
  input: z.object({ plannedMinutes: z.coerce.number().int().min(15).max(MAX_SESSION_H * 60).optional().nullable(), lat: z.coerce.number().min(-90).max(90).optional().nullable(), lng: z.coerce.number().min(-180).max(180).optional().nullable() }),
  run: async ({ tx, actor }, input) => {
    // One open session per person: starting again closes the old one.
    await tx.update(knockSessions).set({ endedAt: new Date() }).where(and(eq(knockSessions.organizationId, actor.organizationId), eq(knockSessions.userId, actor.userId!), isNull(knockSessions.endedAt)));
    let territoryId: string | null = null;
    if (input.lat != null && input.lng != null) {
      const all = await tx.select({ id: territories.id, polygon: territories.polygon }).from(territories).where(eq(territories.organizationId, actor.organizationId));
      territoryId = all.find((t) => inPolygon(input.lat!, input.lng!, t.polygon))?.id ?? null;
    }
    const path: [number, number, number][] = input.lat != null && input.lng != null ? [[input.lat, input.lng, Date.now()]] : [];
    const [k] = await tx.insert(knockSessions).values({ organizationId: actor.organizationId, userId: actor.userId!, plannedMinutes: input.plannedMinutes ?? null, territoryId, path }).returning({ id: knockSessions.id });
    return k;
  },
});

export const stopKnocking = defineCommand({
  name: "canvass.stopKnocking",
  permission: "canvassing.view",
  input: z.object({ lat: z.coerce.number().optional().nullable(), lng: z.coerce.number().optional().nullable() }),
  run: async ({ tx, actor }, input) => {
    const extra = input.lat != null && input.lng != null ? sql`path || jsonb_build_array(jsonb_build_array(${input.lat}::float8, ${input.lng}::float8, ${Date.now()}::bigint))` : sql`path`;
    const rows = await tx.execute<{ id: string }>(sql`
      update knock_sessions set ended_at = now(), path = ${extra}
      where organization_id = ${actor.organizationId} and user_id = ${actor.userId} and ended_at is null returning id`);
    if (!rows.length) throw notFound("Knocking session");
    return { id: rows[0].id };
  },
});

export type SessionStats = {
  id: string;
  userId: string;
  name: string;
  startedAt: string;
  endedAt: string | null;
  plannedMinutes: number | null;
  territory: string | null;
  minutes: number;
  doors: number;
  talks: number;
  sales: number;
  revenueCents: number;
  streets: string[];
  street: string | null;
  last: { lat: number; lng: number } | null;
};

/** Sessions with their numbers, counted from that person's visits between start and stop. */
async function sessionsWithStats(tx: Tx, organizationId: string, where: ReturnType<typeof and>, limit: number): Promise<SessionStats[]> {
  const rows = await tx
    .select({ k: knockSessions, name: user.name, territory: territories.name })
    .from(knockSessions)
    .innerJoin(user, eq(user.id, knockSessions.userId))
    .leftJoin(territories, eq(territories.id, knockSessions.territoryId))
    .where(and(eq(knockSessions.organizationId, organizationId), where))
    .orderBy(desc(knockSessions.startedAt))
    .limit(limit);
  const out: SessionStats[] = [];
  for (const { k, name, territory } of rows) {
    const end = k.endedAt ?? new Date();
    const visits = await tx
      .select({ address: canvassPins.address, contact: canvassStatuses.contact, sale: canvassStatuses.sale, at: canvassVisits.createdAt })
      .from(canvassVisits)
      .innerJoin(canvassPins, eq(canvassPins.id, canvassVisits.pinId))
      .leftJoin(canvassStatuses, eq(canvassStatuses.id, canvassVisits.statusId))
      .where(and(eq(canvassVisits.organizationId, organizationId), eq(canvassVisits.userId, k.userId), gte(canvassVisits.createdAt, k.startedAt), sql`${canvassVisits.createdAt} <= ${end.toISOString()}`))
      .orderBy(asc(canvassVisits.createdAt));
    const [rev] = await tx.execute<{ cents: number }>(sql`
      select coalesce(sum(total_cents), 0)::int as cents from estimates
      where organization_id = ${organizationId} and created_by = ${k.userId} and created_at >= ${k.startedAt.toISOString()} and created_at <= ${end.toISOString()} and deleted_at is null`);
    const streets = [...new Set(visits.map((v) => streetOf(v.address)).filter(Boolean) as string[])];
    const lastPoint = k.path.at(-1);
    out.push({
      id: k.id,
      userId: k.userId,
      name,
      startedAt: k.startedAt.toISOString(),
      endedAt: k.endedAt?.toISOString() ?? null,
      plannedMinutes: k.plannedMinutes,
      territory,
      minutes: Math.max(0, Math.round((end.getTime() - k.startedAt.getTime()) / 60000)),
      doors: visits.length,
      talks: visits.filter((v) => v.contact).length,
      sales: visits.filter((v) => v.sale).length,
      revenueCents: rev?.cents ?? 0,
      streets,
      street: streetOf(visits.at(-1)?.address) ?? null,
      last: lastPoint ? { lat: lastPoint[0], lng: lastPoint[1] } : null,
    });
  }
  return out;
}

/** The session this person has open, if any. Sessions left running past 12 hours are closed. */
export async function mySession(actor: Actor) {
  return query(actor, "canvassing.view", async (tx) => {
    await tx.execute(sql`update knock_sessions set ended_at = started_at + make_interval(hours => ${MAX_SESSION_H}) where organization_id = ${actor.organizationId} and ended_at is null and started_at < now() - make_interval(hours => ${MAX_SESSION_H})`);
    const [s] = await sessionsWithStats(tx, actor.organizationId, and(eq(knockSessions.userId, actor.userId!), isNull(knockSessions.endedAt)), 1);
    return s ?? null;
  });
}

/** Recent sessions: the whole team for managers, your own otherwise. */
export async function recentSessions(actor: Actor, limit = 30) {
  return query(actor, "canvassing.view", (tx) => sessionsWithStats(tx, actor.organizationId, can(actor, "canvassing.manage") ? undefined : eq(knockSessions.userId, actor.userId!), limit));
}

// ---------- Text an area ----------

const areaInput = z.object({ polygon: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).min(3).max(200) });

type AreaContact = { kind: "customer" | "lead"; id: string; name: string; phone: string | null; ok: boolean };

/**
 * Who lives inside an area: customers (by their addresses) and leads (by their pin). Only people who may get
 * marketing texts are reachable: customers who haven't opted out, leads who ticked "send me offers".
 */
async function areaContacts(tx: Tx, organizationId: string, polygon: [number, number][]): Promise<AreaContact[]> {
  const b = bounds(polygon);
  const inBox = (lat: AnyColumn, lng: AnyColumn) => sql`${lat} between ${b.minLat} and ${b.maxLat} and ${lng} between ${b.minLng} and ${b.maxLng}`;
  const cust = await tx
    .select({ id: customers.id, name: customers.displayName, phone: customers.phone, smsOptIn: customers.smsOptIn, lat: addresses.lat, lng: addresses.lng })
    .from(addresses)
    .innerJoin(customers, eq(customers.id, addresses.customerId))
    .where(and(eq(addresses.organizationId, organizationId), isNull(addresses.deletedAt), isNull(customers.deletedAt), inBox(addresses.lat, addresses.lng)));
  const lds = await tx
    .select({ id: leads.id, name: leads.displayName, phone: leads.phone, consent: leads.marketingConsentAt, customerId: leads.customerId, lat: leads.lat, lng: leads.lng })
    .from(leads)
    .where(and(eq(leads.organizationId, organizationId), isNull(leads.deletedAt), inBox(leads.lat, leads.lng)));
  const out = new Map<string, AreaContact>();
  for (const c of cust) if (inPolygon(c.lat!, c.lng!, polygon) && !out.has(`c:${c.id}`)) out.set(`c:${c.id}`, { kind: "customer", id: c.id, name: c.name, phone: c.phone, ok: !!c.phone && c.smsOptIn });
  for (const l of lds) if (!l.customerId && inPolygon(l.lat!, l.lng!, polygon)) out.set(`l:${l.id}`, { kind: "lead", id: l.id, name: l.name, phone: l.phone, ok: !!l.phone && !!l.consent });
  // One text per phone number.
  const seen = new Set<string>();
  return [...out.values()].map((c) => {
    const key = (c.phone ?? "").replace(/\D/g, "").slice(-10);
    if (c.ok && seen.has(key)) return { ...c, ok: false };
    if (c.ok) seen.add(key);
    return c;
  });
}

export async function areaAudience(actor: Actor, polygon: [number, number][]) {
  const { polygon: poly } = areaInput.parse({ polygon });
  return query(actor, "canvassing.manage", async (tx) => {
    const all = await areaContacts(tx, actor.organizationId, poly);
    return { reachable: all.filter((c) => c.ok).length, skipped: all.filter((c) => !c.ok).length, sample: all.filter((c) => c.ok).slice(0, 5).map((c) => c.name) };
  });
}

export const MAX_AREA_TEXTS = 500;

/** Texts everyone reachable inside an area. "Reply STOP to opt out" is added (Canada's anti-spam law). */
export async function textArea(actor: Actor, raw: { polygon: [number, number][]; body: string }) {
  const input = areaInput.extend({ body: z.string().trim().min(5, "Write the message").max(300, "Keep it under 300 characters") }).safeParse(raw);
  if (!input.success) return { ok: false as const, message: input.error.issues[0]?.message ?? "Check the message" };
  if (!can(actor, "canvassing.manage") || !can(actor, "inbox.send")) return { ok: false as const, message: "You don't have permission to text an area." };
  const people = (await query(actor, "canvassing.manage", (tx) => areaContacts(tx, actor.organizationId, input.data.polygon))).filter((c) => c.ok);
  if (!people.length) return { ok: false as const, message: "Nobody in that area can be texted." };
  if (people.length > MAX_AREA_TEXTS) return { ok: false as const, message: `That's ${people.length} people. Draw a smaller area (up to ${MAX_AREA_TEXTS}).` };
  const body = `${input.data.body} Reply STOP to opt out.`;
  let sent = 0;
  let notSent = 0;
  let why: string | null = null;
  for (const c of people) {
    const r = await sendSms(actor, c.kind === "customer" ? { customerId: c.id, body, category: "canvass.area_text" } : { phone: c.phone!, body, category: "canvass.area_text" });
    if (r.ok && (r.data.status === "sent" || r.data.status === "queued")) sent++;
    else {
      notSent++;
      why ??= r.ok ? (r.data.error ?? null) : r.error.message;
    }
  }
  return { ok: true as const, sent, notSent, why };
}
