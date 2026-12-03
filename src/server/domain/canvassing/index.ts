import "server-only";
import { z } from "zod";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { canvassPins, canvassStatuses, canvassVisits, leadSources, memberships, organizations, teamLocations, territories, user } from "@/server/db/schema";
import { notifyUser } from "../notifications";
import { defineCommand, query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { forbidden, invalid, notFound } from "../_core/errors";
import { optEmail, optText } from "../_core/schemas";
import { createLead } from "../leads";
import { SYSTEM_CANVASS_STATUSES } from "@/lib/canvass";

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
      tx.select({ t: territories, assigneeName: user.name }).from(territories).leftJoin(user, eq(user.id, territories.assignedTo)).where(eq(territories.organizationId, actor.organizationId)),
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
    if (input.id) {
      const [t] = await tx.update(territories).set(values).where(and(eq(territories.id, input.id), eq(territories.organizationId, actor.organizationId))).returning({ id: territories.id });
      if (!t) throw notFound("Territory");
      return t;
    }
    const [t] = await tx.insert(territories).values({ organizationId: actor.organizationId, ...values }).returning({ id: territories.id });
    return t;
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
