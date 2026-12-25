import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { invoices, memberships, organizations, outboundBookingTypes, outboundBookings, outboundMessages, outboundOrders, outboundProducts, outboundProspects, outboundWaitlist, user } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { readBrief, readSignedId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { formatInTz } from "@/lib/dates";
import { buildIcs } from "@/lib/ics";
import { formatMoney } from "@/lib/money";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { MAX_PRICE, MIN_CHARGE, orderSum } from "@/lib/shop";
import { MEET_EVERY, MEET_EVERY_KEYS, MOST_MEETINGS, movedAlong, onceEach, repeatDates, repeatWords, type Repeat } from "@/lib/repeats";
import { DAYS, MEET_HOW, dayKey, isFree, openStarts, validZone, type Hours, type SlotRules } from "@/lib/booking-slots";
import { andList, slugify } from "@/lib/utils";
import { assertTheirs, countingEverybody, defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { conflict, DomainError, invalid, notFound, precondition } from "../_core/errors";
import { notifyUser } from "../notifications";
import { cardAccountFor } from "../payments";
import { agencyQuery, assertAgency, assertMember, getProspect, liveAgency, recordActivity, visitorCtx, type Emit, type Prospect } from "./gate";
import { calendarBusy, freshCalendars } from "./calendars";
import { setLifecycle } from "./deals";
import { adInput, fromAd, intakeProspect, plainName } from "./intake";
import { answered } from "./waiting";
import { deliverMessage, queueMessage } from "./messages";
import { taxOn } from "./shop";

/** Booking pages. A prospect picks a time, a person who is free gets the meeting, and both are told. */

const T = outboundBookingTypes;
const B = outboundBookings;
const W = outboundWaitlist;
export type BookingType = typeof T.$inferSelect;
export type Booking = typeof B.$inferSelect;
type Ctx = { tx: Tx; actor: Pick<Actor, "organizationId" | "userId">; emit: Emit };

// ---- Meeting types ----

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00");
const hoursInput = z.partialRecord(z.enum(DAYS), z.array(z.tuple([time, time])).max(4)).transform((h, c) => {
  for (const d of DAYS) {
    const spans = [...(h[d] ?? [])].sort((a, b) => a[0].localeCompare(b[0]));
    if (spans.some(([a, b], i) => a >= b || (i > 0 && spans[i - 1][1] > a))) c.addIssue({ code: "custom", message: "Closing time must be after opening time, and hours can't overlap" });
    if (spans.length) h[d] = spans;
    else delete h[d];
  }
  if (!Object.keys(h).length) c.addIssue({ code: "custom", message: "Open at least one day" });
  return h as Hours;
});

export const listBookingTypes = (actor: Actor) => agencyQuery(actor, "leads.view", (tx) => tx.select().from(T).where(eq(T.organizationId, actor.organizationId)).orderBy(desc(T.active), asc(T.createdAt)));

const MAX_SEATS = 100;
export const bookingTypeInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name it").max(80),
  description: z.string().trim().max(1000).optional().transform((v) => v || null),
  minutes: z.coerce.number().int().min(5, "At least 5 minutes").max(480),
  stepMinutes: z.coerce.number().int().refine((n) => [10, 15, 20, 30, 45, 60].includes(n)).default(30),
  how: z.enum(["phone", "video", "in_person"]),
  place: z.string().trim().max(500).optional().transform((v) => v || null),
  hostIds: z.array(z.uuid()).min(1, "Choose who takes these").max(20),
  together: z.boolean().default(false),
  hours: hoursInput,
  bufferMinutes: z.coerce.number().int().min(0).max(240).default(0),
  noticeHours: z.coerce.number().int().min(0).max(720).default(4),
  horizonDays: z.coerce.number().int().min(1).max(180).default(30),
  dailyMax: z.union([z.coerce.number().int().min(1).max(50), z.null()]).default(null),
  seats: z.coerce.number().int().min(1, "At least one").max(MAX_SEATS, `Up to ${MAX_SEATS} people`).default(1),
  waitlist: z.boolean().default(false),
  questions: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{1,12}$/), label: z.string().trim().min(1, "Write the question").max(200), required: z.boolean() })).max(10).default([]),
  reminders: z.array(z.object({ minutes: z.number().int().min(5).max(10080), channel: z.enum(["email", "sms"]) })).max(6).default([]),
  priceCents: z.coerce.number().int().min(0).max(MAX_PRICE, "That's a lot for one meeting").default(0).refine((n) => n === 0 || n >= MIN_CHARGE, "The price has to be at least $0.50"),
  taxable: z.boolean().default(true),
  terms: z.string().trim().max(1500).optional().transform((v) => v || null),
  active: z.boolean().default(true),
});

export const saveBookingType = defineCommand({
  name: "outbound.saveBookingType",
  permission: "leads.edit",
  input: bookingTypeInput,
  run: async ({ tx, actor }, { id, ...v }) => {
    await assertAgency(tx, actor);
    for (const h of new Set(v.hostIds)) await assertMember(tx, actor, h);
    if (v.how === "video" && (!v.place || !/^https:\/\/[^\s]+$/i.test(v.place))) throw invalid("Paste the link people join with, starting with https://", { place: ["Paste the link people join with"] });
    if (v.how === "in_person" && !v.place) throw invalid("Add the address", { place: ["Add the address"] });
    if (v.seats > 1 && v.how === "phone") throw invalid("A group meets by video or in person", { how: ["A group meets by video or in person"] });
    if (v.priceCents > 0) {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
      if (v.active && !cardAccountFor(org)) throw invalid("Connect Stripe before you charge for a meeting. It's under Settings, Billing.", { priceCents: ["Connect Stripe first"] });
      // Buyers of that product already paid, and this would charge them again.
      const [p] = id ? await tx.select({ name: outboundProducts.name }).from(outboundProducts).where(and(eq(outboundProducts.bookingId, id), eq(outboundProducts.organizationId, actor.organizationId))).limit(1) : [];
      if (p) throw invalid(`People who buy "${p.name}" in your shop pick a time here, so it can't have a price of its own.`, { priceCents: [`It comes with "${p.name}" in your shop`] });
    }
    const hostIds = [...new Set(v.hostIds)];
    // A group has one host, and one person is never "everybody together".
    const values = { ...v, hostIds, together: v.together && hostIds.length > 1 && v.seats === 1, waitlist: v.waitlist && v.seats > 1 };
    if (id) {
      const [r] = await tx.update(T).set(values).where(and(eq(T.id, id), eq(T.organizationId, actor.organizationId))).returning({ id: T.id, slug: T.slug });
      if (!r) throw notFound("Meeting type");
      return r;
    }
    const base = slugify(v.name).slice(0, 40) || "meeting";
    const taken = new Set((await tx.select({ key: T.key }).from(T).where(eq(T.organizationId, actor.organizationId))).map((x) => x.key));
    let key = base.replaceAll("-", "_");
    for (let i = 2; taken.has(key); i++) key = `${base.replaceAll("-", "_")}_${i}`;
    const [r] = await tx.insert(T).values({ organizationId: actor.organizationId, ...values, key, slug: `${base}-${randomBytes(3).toString("hex")}` }).returning({ id: T.id, slug: T.slug });
    return r;
  },
});

export const deleteBookingType = defineCommand({
  name: "outbound.deleteBookingType",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    // Meetings already booked keep their own title, time and place.
    await tx.delete(T).where(and(eq(T.id, id), eq(T.organizationId, actor.organizationId)));
  },
});

// ---- Free times ----

const rulesOf = (t: BookingType, tz: string): SlotRules => ({ minutes: t.minutes, stepMinutes: t.stepMinutes, bufferMinutes: t.bufferMinutes, noticeHours: t.priceCents ? Math.max(1, t.noticeHours) : t.noticeHours, horizonDays: t.horizonDays, dailyMax: t.dailyMax, hours: t.hours, timezone: tz });

/** What nobody else can have: booked, blocked, or being paid for right now. */
const inUse = (now: Date) => or(inArray(B.status, ["booked", "blocked"]), and(eq(B.status, "held"), gt(B.heldUntil, now)));
const coming = (now: Date) => or(eq(B.status, "booked"), and(eq(B.status, "held"), gt(B.heldUntil, now)));
/** Times somebody never paid for. The database would still refuse them to others, so they're let go before anything is booked. */
export const letLapse = (tx: Tx, hostIds: string[], now: Date) => tx.update(B).set({ status: "lapsed" }).where(and(inArray(B.hostId, hostIds), eq(B.status, "held"), lte(B.heldUntil, now)));

/** What everybody in one group meeting shares, whoever hosts it. */
const slotKey = (typeId: string, at: Date) => `${typeId}|${at.toISOString()}`;
export const isGroupSlot = (slot: string) => slot.includes("|");

/** `who` can take it, those already hosting that group first. `on` are the ones hosting it, `left` the places left. */
type Free = { who: string[]; on: string[]; left: number };

/** Everything that keeps each host from taking a meeting: other meetings, blocked time, jobs, approved time off and their own calendars. */
async function busyTimes(tx: Tx, organizationId: string, hostIds: string[], tz: string, from: Date, to: Date, now: Date, except?: string) {
  const busy = new Map(hostIds.map((h) => [h, [] as { start: Date; end: Date }[]]));
  const wide = { from: new Date(from.getTime() - 86400_000), to: new Date(to.getTime() + 86400_000) };
  // A person can work for more than one business; their meetings anywhere count.
  for (const b of await tx.select({ id: B.id, withId: B.withId, hostId: B.hostId, start: B.startsAt, end: B.endsAt }).from(B).where(and(inArray(B.hostId, hostIds), inUse(now), lt(B.startsAt, wide.to), gt(B.endsAt, wide.from)))) if (!except || (b.id !== except && b.withId !== except)) busy.get(b.hostId!)?.push(b);
  for (const j of await tx.execute<{ user_id: string; a: string; b: string }>(sql`select user_id, lower(during) as a, upper(during) as b from job_assignments where active and during && tstzrange(${wide.from.toISOString()}, ${wide.to.toISOString()}) and user_id in (${sql.join(hostIds.map((h) => sql`${h}`), sql`, `)})`)) busy.get(j.user_id)?.push({ start: new Date(j.a), end: new Date(j.b) });
  for (const o of await tx.execute<{ user_id: string; a: string; b: string }>(sql`select user_id, (starts_on::timestamp at time zone ${tz}) as a, ((ends_on + 1)::timestamp at time zone ${tz}) as b from time_off where organization_id = ${organizationId} and status = 'approved' and ends_on >= ${wide.from.toISOString()}::date and starts_on <= ${wide.to.toISOString()}::date and user_id in (${sql.join(hostIds.map((h) => sql`${h}`), sql`, `)})`)) busy.get(o.user_id)?.push({ start: new Date(o.a), end: new Date(o.b) });
  for (const c of await calendarBusy(tx, hostIds)) for (const [a, b] of c.busy) if (a < wide.to.getTime() && b > wide.from.getTime()) busy.get(c.userId)?.push({ start: new Date(a), end: new Date(b) });
  return busy;
}

/** Free start times with who could take each. */
async function freeTimes(tx: Tx, t: BookingType, tz: string, from: Date, to: Date, now: Date, opts: { except?: string; anyNotice?: boolean; /** Days ahead that can be had, when it isn't what the page offers. */ reach?: number; /** Only these starts matter. */ only?: Set<number>; /** Also groups with nothing left, with nobody who can take them. */ full?: boolean } = {}): Promise<Map<number, Free>> {
  const active = (await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, t.organizationId), inArray(memberships.userId, t.hostIds), eq(memberships.status, "active")))).map((m) => m.id);
  const hosts = t.hostIds.filter((h) => active.includes(h));
  const out = new Map<number, Free>();
  if (!hosts.length) return out;
  const r = { ...rulesOf(t, tz), ...(opts.anyNotice ? { noticeHours: 0 } : {}), ...(opts.reach ? { horizonDays: opts.reach } : {}) };
  const starts = openStarts(r, from, to, now).filter((s) => !opts.only || opts.only.has(s.getTime()));
  if (!starts.length) return out;
  const busy = await busyTimes(tx, t.organizationId, hosts, tz, starts[0], starts.at(-1)!, now, opts.except);
  const perDay = new Map<string, Set<string>>();
  const taken = new Map<string, number>();
  if (t.dailyMax || t.seats > 1) {
    const rows = await tx.select({ id: B.id, hostId: B.hostId, at: B.startsAt, slot: B.slot }).from(B).where(and(eq(B.organizationId, t.organizationId), eq(B.typeId, t.id), coming(now), gte(B.startsAt, new Date(starts[0].getTime() - 86400_000)), lt(B.startsAt, new Date(starts.at(-1)!.getTime() + 86400_000))));
    for (const b of rows) {
      if (b.id === opts.except) continue;
      const day = `${t.together ? "" : b.hostId}|${dayKey(b.at, tz)}`;
      // A group counts as one meeting, however many come.
      perDay.set(day, (perDay.get(day) ?? new Set()).add(b.slot));
      taken.set(`${b.hostId}|${b.slot}`, (taken.get(`${b.hostId}|${b.slot}`) ?? 0) + 1);
    }
  }
  for (const s of starts) {
    if (t.together) {
      const full = !!t.dailyMax && (perDay.get(`|${dayKey(s, tz)}`)?.size ?? 0) >= t.dailyMax;
      if (!full && hosts.every((h) => isFree(s, r, busy.get(h)!))) out.set(s.getTime(), { who: hosts, on: [], left: 1 });
      continue;
    }
    const has = (h: string) => taken.get(`${h}|${slotKey(t.id, s)}`) ?? 0;
    // Somebody already hosting this group is there anyway, so only the places count.
    const on = hosts.filter((h) => has(h) > 0 && has(h) < t.seats);
    const open = hosts.filter((h) => !has(h) && isFree(s, r, busy.get(h)!) && (!t.dailyMax || (perDay.get(`${h}|${dayKey(s, tz)}`)?.size ?? 0) < t.dailyMax));
    if (on.length || open.length) out.set(s.getTime(), { who: [...on, ...open], on, left: on.reduce((n, h) => n + t.seats - has(h), 0) + open.length * t.seats });
    else if (opts.full && t.seats > 1 && hosts.some((h) => has(h) >= t.seats)) out.set(s.getTime(), { who: [], on: [], left: 0 });
  }
  return out;
}

/** While somebody picks a time, calendars read in the last few minutes will do. Taking one looks again. */
const LOOKING = 5 * 60_000;
const TAKING = 60_000;

/** Places left in a group at one time. 0 when it's full, and nothing when it can't be booked at all. */
export const placesAt = async (tx: Tx, t: BookingType, tz: string, at: Date, now: Date) => (await freeTimes(tx, t, tz, at, new Date(at.getTime() + 60_000), now, { full: true })).get(at.getTime())?.left;

export async function typeBySlug(tx: Tx, slug: string) {
  const [t] = await tx.select().from(T).where(and(eq(T.slug, slug), eq(T.active, true)));
  const org = t ? await liveAgency(tx, t.organizationId) : null;
  return t && org ? { t, org } : null;
}

const range = (from: string, to: string) => {
  const [a, b] = [new Date(from), new Date(to)];
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b <= a || b.getTime() - a.getTime() > 45 * 86400_000) throw invalid("Pick a shorter stretch of days");
  return [a, b] as const;
};

/** Who a personal booking link is for: one from our message, or the short-lived one a form hands on. */
const whoFrom = (token: string | null | undefined) => (token ? (readSignedId("book", token) ?? readBrief("book-next", token)) : null);

/** What one place costs, as a line on an order. Null when it's free. */
export function priceOf(t: BookingType, org: typeof organizations.$inferSelect) {
  if (!t.priceCents) return null;
  const line = { productId: t.id, name: t.name, unitCents: t.priceCents, quantity: 1, taxBps: taxOn(org, t) };
  return { line, sum: orderSum([line], null, 0) };
}

/** The booking page, and what we already know about the person when they came from our message. */
export async function publicBookingPage(slug: string, prospectToken?: string | null) {
  const db = systemDb() as unknown as Tx;
  const f = await typeBySlug(db, slug);
  if (!f) return null;
  const pid = whoFrom(prospectToken);
  const [p] = pid ? await db.select({ name: outboundProspects.contactName, email: outboundProspects.email, phone: outboundProspects.phone, company: outboundProspects.company }).from(outboundProspects).where(and(eq(outboundProspects.id, pid), eq(outboundProspects.organizationId, f.org.id))) : [];
  const price = priceOf(f.t, f.org);
  return { price: price && { ...price.sum, currency: f.org.currency, terms: f.t.terms, open: cardAccountFor(f.org) !== null }, type: { slug: f.t.slug, name: f.t.name, description: f.t.description, minutes: f.t.minutes, how: f.t.how, questions: f.t.questions, texts: f.t.reminders.some((r) => r.channel === "sms"), horizonDays: f.t.horizonDays, group: f.t.seats > 1 }, org: { name: f.org.name, phone: f.org.phone, timezone: f.org.timezone, logoUrl: f.org.logoData ? `/api/logo/${f.org.id}` : f.org.logoUrl }, known: p ?? null };
}

export const publicSlots = async (slug: string, from: string, to: string) => (await publicPlaces(slug, from, to)).filter((s) => s.left !== 0).map((s) => s.at);

/** Free times, and for a group how many places each has left. None left means there's a waitlist. Never who else is coming. */
export async function publicPlaces(slug: string, from: string, to: string): Promise<{ at: string; left: number | null }[]> {
  const [a, b] = range(from, to);
  const db = systemDb() as unknown as Tx;
  const f = await typeBySlug(db, slug);
  if (!f) return [];
  await freshCalendars(f.t.hostIds, LOOKING);
  return [...(await freeTimes(db, f.t, f.org.timezone, a, b, new Date(), { full: f.t.waitlist }))].map(([at, x]) => ({ at: new Date(at).toISOString(), left: f.t.seats > 1 ? x.left : null }));
}

/** How far ahead the team can go. */
const A_YEAR = 400;
/** A guest moves within what the page offers. One of a series can be months away, and can also move around its own date. */
const reachOf = (b: Pick<Booking, "startsAt" | "seriesId">, t: Pick<BookingType, "horizonDays">, now: Date) => !b.seriesId ? t.horizonDays : Math.max(t.horizonDays, Math.min(A_YEAR, Math.ceil((b.startsAt.getTime() - now.getTime()) / 86400_000) + 14));

/** Free times for a meeting that's being moved. */
export async function moveSlots(token: string, from: string, to: string): Promise<string[]> {
  const [a, b] = range(from, to);
  const id = readSignedId("meeting", token);
  if (!id) return [];
  const db = systemDb() as unknown as Tx;
  const [bk] = await db.select().from(B).where(and(eq(B.id, id), eq(B.status, "booked")));
  const [t] = bk?.typeId ? await db.select().from(T).where(eq(T.id, bk.typeId)) : [];
  const org = t ? await liveAgency(db, t.organizationId) : null;
  if (!t || !org) return [];
  await freshCalendars(t.hostIds, LOOKING);
  return [...(await freeTimes(db, t, org.timezone, a, b, new Date(), { except: bk.id, reach: reachOf(bk, t, new Date()) })).keys()].map((x) => new Date(x).toISOString());
}

/** Free times for the team. With a meeting, it's that one being moved; `rest` when the ones after it go along, which needs the same person. */
export const teamSlots = (actor: Actor, typeId: string, from: string, to: string, moving?: { id: string; rest: boolean }) =>
  agencyQuery(actor, "leads.edit", async (tx) => {
    const [a, b] = range(from, to);
    const [t] = await tx.select().from(T).where(and(eq(T.id, typeId), eq(T.organizationId, actor.organizationId)));
    if (!t) throw notFound("Meeting type");
    const [m] = moving ? await tx.select({ id: B.id, hostId: B.hostId }).from(B).where(and(eq(B.id, moving.id), eq(B.typeId, t.id), eq(B.organizationId, actor.organizationId))) : [];
    if (moving && !m) throw notFound("Meeting");
    const free = await countingEverybody(tx, actor, () => freeTimes(tx, t, actor.timezone, a, b, new Date(), { except: m?.id, anyNotice: true, reach: m ? A_YEAR : undefined }));
    return [...free].filter(([, f]) => !moving?.rest || t.together || f.who.includes(m?.hostId ?? "")).map(([x]) => new Date(x).toISOString());
  });

const repeatInput = z.object({ every: z.enum(MEET_EVERY_KEYS), times: z.number().int().min(2, "Book at least two") }).refine((r) => r.times <= MOST_MEETINGS[r.every], "That's more than can be booked in one go");

/** Which dates of a meeting that repeats can be had. One person takes them all: the owner, or whoever is free most often. */
async function seriesTimes(tx: Tx, t: BookingType, org: { id: string; timezone: string }, p: { ownerId: string | null }, first: Date, repeat: Repeat, now: Date): Promise<{ hosts: string[]; dates: { at: Date; free: boolean }[] }> {
  const dates = repeatDates(first, repeat, org.timezone);
  const free = await freeTimes(tx, t, org.timezone, dates[0], new Date(dates.at(-1)!.getTime() + 60_000), now, { anyNotice: true, reach: A_YEAR, only: new Set(dates.map((d) => d.getTime())) });
  const who = (d: Date) => free.get(d.getTime())?.who ?? [];
  if (t.together) return { hosts: who(first), dates: dates.map((at) => ({ at, free: who(at).length > 0 })) };
  const could = who(first);
  const load = await comingUp(tx, org.id, could);
  const often = new Map(could.map((h) => [h, dates.filter((d) => who(d).includes(h)).length]));
  const host = p.ownerId && could.includes(p.ownerId) ? p.ownerId : [...could].sort((a, b) => often.get(b)! - often.get(a)! || (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
  return { hosts: host ? [host] : [], dates: dates.map((at) => ({ at, free: !!host && who(at).includes(host) })) };
}

/** The dates a repeating meeting would get, before anything is booked. */
export const seriesPreview = (actor: Actor, raw: { prospectId: string; typeId: string; at: string } & Repeat) =>
  agencyQuery(actor, "leads.edit", async (tx) => {
    const v = z.object({ prospectId: z.uuid(), typeId: z.uuid(), at: z.iso.datetime({ offset: true }).transform((x) => new Date(x)), repeat: repeatInput }).parse({ ...raw, repeat: { every: raw.every, times: raw.times } });
    const p = await getProspect(tx, actor, v.prospectId);
    const [t] = await tx.select().from(T).where(and(eq(T.id, v.typeId), eq(T.organizationId, actor.organizationId)));
    if (!t || t.seats > 1) throw notFound("Meeting type");
    const s = await countingEverybody(tx, actor, () => seriesTimes(tx, t, { id: actor.organizationId, timezone: actor.timezone }, p, v.at, v.repeat, new Date()));
    return s.dates.map((d) => ({ at: d.at.toISOString(), free: d.free }));
  });

// ---- Booking ----

export const manageUrl = (bookingId: string) => `${appUrl()}/b/m/${signId("meeting", bookingId)}`;
export const whenWords = (d: Date, tz: string) => `${formatInTz(d, tz, "EEEE, MMMM d 'at' h:mm a")} (${new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? tz})`;
/** What a person types can't turn into a fill-in. */
export const flat = (s: string | null) => (s ?? "").replaceAll("{{", "{ {");
const TAKEN = "Someone just took that time. Pick another one.";

function whereLine(b: Pick<Booking, "how" | "place" | "guestPhone">) {
  if (b.how === "video") return `Join here: ${flat(b.place)}`;
  if (b.how === "in_person") return `Where: ${flat(b.place)}`;
  return b.guestPhone ? `We'll call you at ${formatPhone(b.guestPhone)}.` : "We'll call you.";
}

/**
 * What a meeting at this time looks like. Joining a group that already has people means their meeting, with the end,
 * name and place they were told, even when the booking page has changed since.
 */
async function meetingAt(tx: Tx, t: BookingType, at: Date, hostId: string): Promise<Pick<Booking, "slot" | "title" | "endsAt" | "how" | "place">> {
  const own = { title: t.name, endsAt: new Date(at.getTime() + t.minutes * 60_000), how: t.how, place: t.place };
  if (t.seats === 1) return { slot: randomUUID(), ...own };
  const slot = slotKey(t.id, at);
  const [other] = await tx.select({ title: B.title, endsAt: B.endsAt, how: B.how, place: B.place }).from(B).where(and(eq(B.slot, slot), eq(B.hostId, hostId), eq(B.organizationId, t.organizationId), eq(B.status, "booked"))).limit(1);
  return { slot, ...(other ?? own) };
}

type Taking = { at: Date; timezone: string; answers: { label: string; answer: string }[]; phone: string | null; textOk: boolean; source: "page" | "team"; anyNotice?: boolean };

/** Takes a time that has just been checked, for good or until they've paid. Two people racing for it: the database lets one through. */
async function takeTime(ctx: Ctx, typeId: string, org: typeof organizations.$inferSelect, p: Prospect, v: Taking, heldUntil: Date | null = null): Promise<{ b: Booking; t: BookingType }> {
  const [t] = await ctx.tx.select().from(T).where(and(eq(T.id, typeId), eq(T.organizationId, org.id))).for("update");
  if (!t || (v.source === "page" && !t.active)) throw notFound("Booking page");
  await letLapse(ctx.tx, t.hostIds, new Date());
  const free = (await freeTimes(ctx.tx, t, org.timezone, v.at, new Date(v.at.getTime() + 60_000), new Date(), { anyNotice: v.anyNotice })).get(v.at.getTime());
  // Said only to the team. On the public page it would tell a stranger who's coming.
  if (v.source === "team" && t.seats > 1 && (await ctx.tx.select({ id: B.id }).from(B).where(and(eq(B.slot, slotKey(t.id, v.at)), eq(B.organizationId, org.id), eq(B.prospectId, p.id), coming(new Date()))).limit(1)).length) throw precondition("They already have a place at that time.");
  // The next person joins a group that already has somebody before a second one starts.
  const could = free?.on.length ? free.on : (free?.who ?? []);
  if (!could.length) throw precondition(TAKEN);
  // Round robin: whoever has the fewest meetings coming up. Their own prospect goes to its owner when they're free.
  const load = await comingUp(ctx.tx, org.id, could);
  const host = p.ownerId && could.includes(p.ownerId) ? p.ownerId : [...could].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
  const meeting = await meetingAt(ctx.tx, t, v.at, host);
  const [b] = await ctx.tx
    .insert(B)
    .values({ organizationId: org.id, typeId: t.id, prospectId: p.id, hostId: host, startsAt: v.at, ...meeting, guestTimezone: v.timezone, answers: v.answers, guestPhone: v.phone, textOk: v.textOk, source: v.source, status: heldUntil ? "held" : "booked", heldUntil })
    .returning();
  if (t.together) await seatOthers(ctx.tx, b, could);
  if (t.seats > 1 && free!.left <= 1) await fullAgain(ctx.tx, t.id, v.at);
  return { b, t };
}

/** Somebody took the last place, so whoever is waiting hears about the next one that opens. */
const fullAgain = (tx: Tx, typeId: string, at: Date) => tx.update(W).set({ toldAt: null }).where(and(eq(W.typeId, typeId), eq(W.startsAt, at), isNull(W.ended)));
/** They have a place now, however they got it. */
const doneWaiting = (tx: Tx, b: Pick<Booking, "typeId" | "startsAt" | "prospectId">) => (b.typeId && b.prospectId ? tx.update(W).set({ ended: "booked" }).where(and(eq(W.typeId, b.typeId), eq(W.startsAt, b.startsAt), eq(W.prospectId, b.prospectId), isNull(W.ended))) : null);
/** After a place may have opened. The timer does this too, so a problem here only makes it a little later. */
const tellWaiting = async (organizationId: string) => (await import("./waitlist")).tellWaiting(new Date(), organizationId).catch((e) => console.error("waitlist", e));

/** How many meetings each of them has ahead. */
const comingUp = async (tx: Tx, organizationId: string, hostIds: string[]) =>
  new Map(hostIds.length ? (await tx.select({ hostId: B.hostId, n: sql<number>`count(distinct ${B.slot})::int` }).from(B).where(and(eq(B.organizationId, organizationId), coming(new Date()), gt(B.startsAt, new Date()), inArray(B.hostId, hostIds))).groupBy(B.hostId)).map((r) => [r.hostId!, r.n]) : []);

/** Takes every date of a repeating meeting that's free. The ones that aren't are left out and said. */
async function takeSeries(ctx: Ctx, typeId: string, org: typeof organizations.$inferSelect, p: Prospect, v: Taking, repeat: Repeat): Promise<{ all: Booking[]; t: BookingType; skipped: Date[] }> {
  const now = new Date();
  const [t] = await ctx.tx.select().from(T).where(and(eq(T.id, typeId), eq(T.organizationId, org.id))).for("update");
  if (!t) throw notFound("Booking page");
  if (t.seats > 1) throw precondition("A group meeting can't repeat. Book each one by itself.");
  await letLapse(ctx.tx, t.hostIds, now);
  const s = await seriesTimes(ctx.tx, t, org, p, v.at, repeat, now);
  if (!s.dates[0].free) throw precondition(TAKEN);
  const free = s.dates.filter((d) => d.free);
  const first = randomUUID();
  const meeting = { organizationId: org.id, typeId: t.id, prospectId: p.id, hostId: p.ownerId && s.hosts.includes(p.ownerId) ? p.ownerId : s.hosts[0], title: t.name, how: t.how, place: t.place, guestTimezone: v.timezone, answers: v.answers, guestPhone: v.phone, textOk: v.textOk, source: v.source, ...(free.length > 1 ? { seriesId: first, repeats: repeat.every } : {}) };
  const all = await ctx.tx.insert(B).values(free.map(({ at }, i) => ({ ...meeting, id: i ? randomUUID() : first, startsAt: at, endsAt: new Date(at.getTime() + t.minutes * 60_000) }))).returning();
  all.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (t.together) for (const b of all) await seatOthers(ctx.tx, b, s.hosts);
  return { all, t, skipped: s.dates.filter((d) => !d.free).map((d) => d.at) };
}

/** Takes the time of everybody else who's in this meeting. The database refuses when one of them just got another one. */
async function seatOthers(tx: Tx, b: Booking, hostIds: string[]) {
  const others = hostIds.filter((h) => h !== b.hostId);
  if (others.length) await tx.insert(B).values(others.map((hostId) => ({ organizationId: b.organizationId, withId: b.id, hostId, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt, how: b.how, place: b.place, source: b.source, status: b.status === "held" ? "held" : "blocked", heldUntil: b.heldUntil })));
}

/** The time is theirs: their record moves on, and workflows can start. */
async function settle(ctx: Ctx, b: Booking, org: typeof organizations.$inferSelect, p: Prospect, note?: string | null) {
  await setLifecycle(ctx, p.id, "meeting");
  await ctx.tx.update(outboundProspects).set({ nextCallAt: null, ...(p.ownerId ? {} : { ownerId: b.hostId }) }).where(eq(outboundProspects.id, p.id));
  await answered(ctx.tx, org.id, { prospectId: p.id });
  await doneWaiting(ctx.tx, b);
  await recordActivity(ctx.tx, ctx.actor, p.id, { kind: "booking", title: `Booked ${b.title}`, detail: [whenWords(b.startsAt, org.timezone), ...b.answers.map((a) => `${a.label}: ${a.answer}`), note].filter(Boolean).join("\n"), link: "/outbound/bookings" });
  await ctx.emit({ type: "outbound.booked", entityType: "outbound_prospect", entityId: p.id, payload: { bookingId: b.id, typeId: b.typeId } });
}

/**
 * The confirmation, sent right away, and the reminders still ahead. A meeting that repeats gets one confirmation with
 * every date in it; `remind` are the ones that need new reminders. Returns what to send now.
 */
async function queueNotices(ctx: Ctx, b: Booking, p: Prospect, reminders: BookingType["reminders"], hostName: string | null, kind: "booked" | "moved", all: Booking[] = [b], remind: Booking[] = all): Promise<string[]> {
  const tz = b.guestTimezone ?? "UTC";
  const title = flat(b.title);
  const withWho = hostName ? ` with ${flat(hostName)}` : "";
  const how = all.length > 1 && b.repeats ? repeatWords(b.repeats, b.startsAt, tz) : "";
  const often = kind === "booked" && how ? `, ${how[0].toLowerCase()}${how.slice(1)}` : "";
  const when = all.length > 1 ? all.map((x) => `- ${whenWords(x.startsAt, tz)}`).join("\n") : whenWords(b.startsAt, tz);
  const first = await queueMessage(ctx, p, {
    source: "booking",
    bookingId: b.id,
    channel: "email",
    subject: `${kind === "booked" ? "Booked" : "Moved"}: ${title}, ${all.length > 1 ? "from " : ""}${formatInTz(b.startsAt, tz, "EEE MMM d, h:mm a")}`,
    body: `Hi {{first_name}},\n\n${kind === "booked" ? "You're booked" : all.length > 1 ? "Your new times are set" : "Your new time is set"}: ${title}${withWho}${often}.\n${when}\n\n${whereLine(b)}\n\n${all.length > 1 ? "Move or cancel one of them, or add them to your calendar" : "Move or cancel it, or add it to your calendar"}: ${manageUrl(b.id)}`,
  });
  for (const x of remind) await queueReminders(ctx, x, p, reminders, withWho);
  return "id" in first ? [first.id] : [];
}

async function queueReminders(ctx: Ctx, b: Booking, p: Prospect, reminders: BookingType["reminders"], withWho: string) {
  const tz = b.guestTimezone ?? "UTC";
  const title = flat(b.title);
  const link = manageUrl(b.id);
  const mine = { source: "booking" as const, bookingId: b.id };
  for (const r of reminders) {
    const sendAt = new Date(b.startsAt.getTime() - r.minutes * 60_000);
    // Booked closer than the reminder: the confirmation is the reminder.
    if (sendAt.getTime() < Date.now() + 10 * 60_000 || (r.channel === "sms" && !b.textOk)) continue;
    if (r.channel === "email") await queueMessage(ctx, p, { ...mine, channel: "email", sendAt, subject: `Reminder: ${title}, ${formatInTz(b.startsAt, tz, "EEE h:mm a")}`, body: `Hi {{first_name}},\n\nA reminder of ${title}${withWho}.\n${whenWords(b.startsAt, tz)}\n\n${whereLine(b)}\n\nNeed to move or cancel it? ${link}` });
    else await queueMessage(ctx, p, { ...mine, channel: "sms", sendAt, body: `Reminder from {{my_company}}: ${title}, ${formatInTz(b.startsAt, tz, "EEE MMM d 'at' h:mm a")}. Move or cancel: ${link}` });
  }
}

const dropReminders = (tx: Tx, ...ids: string[]) => tx.update(outboundMessages).set({ status: "canceled", error: "The meeting changed" }).where(and(inArray(outboundMessages.bookingId, ids), eq(outboundMessages.status, "scheduled")));
/** Everybody hosting it, whoever leads it first. */
const hostsOf = async (tx: Tx, b: Pick<Booking, "id" | "organizationId">) =>
  tx.select({ id: user.id, name: user.name }).from(B).innerJoin(user, eq(user.id, B.hostId)).where(and(or(eq(B.id, b.id), eq(B.withId, b.id)), eq(B.organizationId, b.organizationId))).orderBy(sql`${B.withId} is not null`, asc(user.name));
const namesOf = async (tx: Tx, b: Pick<Booking, "id" | "organizationId">) => andList((await hostsOf(tx, b)).map((h) => h.name)) || null;

/** Sending happens after the booking is saved, and a mail problem never undoes a booking. */
export async function sendNow(ids: string[]) {
  for (const id of ids) await deliverMessage(id).catch((e) => console.error(e));
}
async function tellHosts(b: Booking, title: string, body: string, /** Whoever did it already knows. */ except?: string | null) {
  try {
    for (const h of await hostsOf(systemDb() as unknown as Tx, b)) if (h.id !== except) await notifyUser(b.organizationId, h.id, { type: "outbound.booked", title, body, link: b.prospectId ? `/outbound/prospects/${b.prospectId}` : "/outbound/bookings" });
  } catch (e) {
    console.error(e);
  }
}

export const publicBookingInput = z.object({
  at: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
  timezone: z.string().max(60).optional(),
  name: z.string().trim().min(1, "Enter your name").max(80),
  company: z.string().trim().max(120).optional(),
  email: z.email("Enter your email address").max(200),
  phone: z.string().trim().max(30).optional(),
  textOk: z.boolean().default(false),
  answers: z.record(z.string(), z.string().trim().max(2000)).default({}),
  prospect: z.string().max(80).optional(),
  click: adInput,
});

/** What somebody typed on the public page, checked against what the page asks for. */
async function readGuest(slug: string, raw: z.input<typeof publicBookingInput>) {
  const v = publicBookingInput.parse(raw);
  const f = await typeBySlug(systemDb() as unknown as Tx, slug);
  if (!f) throw notFound("Booking page");
  const { t, org } = f;
  if (t.how === "phone" && !v.phone) throw invalid("Enter the number to call", { phone: ["Enter the number to call"] });
  if (v.phone && v.phone.replace(/\D/g, "").length < 10) throw invalid("Enter a 10-digit phone number", { phone: ["Enter a 10-digit phone number"] });
  await freshCalendars(t.hostIds, TAKING);
  const answers = t.questions.map((q) => ({ label: q.label, answer: v.answers[q.id] ?? "", q }));
  const gap = answers.find((a) => a.q.required && !a.answer);
  if (gap) throw invalid(`Answer "${gap.label}"`, { [`q_${gap.q.id}`]: ["This one is needed"] });
  return { t, org, v, tz: validZone(v.timezone) ? v.timezone : org.timezone, phone: normalizePhone(v.phone), pid: whoFrom(v.prospect), ad: await fromAd(org.id, v.click, `/b/${t.slug}`), answers: answers.filter((a) => a.answer).map(({ label, answer }) => ({ label, answer })) };
}
type Guest = Awaited<ReturnType<typeof readGuest>>;

/** Finds or adds their record, and takes the time for them. */
async function seatGuest(ctx: Ctx, g: Guest, affiliate: string | null, heldUntil: Date | null) {
  const { t, org, v, phone } = g;
  const [known] = g.pid ? await ctx.tx.select().from(outboundProspects).where(and(eq(outboundProspects.id, g.pid), eq(outboundProspects.organizationId, org.id))).for("update") : [];
  const { prospect: p } = await intakeProspect(ctx, { name: v.name, company: v.company, email: v.email, phone: v.phone, timezone: g.tz, source: `Booking page: ${t.name}`, consentNote: `${heldUntil ? "Started to book" : "Booked"} ${t.name}`, affiliate, ad: g.ad }, known);
  // Reminders go to the number on record. Somebody else's number never said yes to them.
  return { p, ...(await takeTime(ctx, t.id, org, p, { at: v.at, timezone: g.tz, answers: g.answers, phone, textOk: v.textOk && !!phone && phone === p.phone, source: "page" }, heldUntil)) };
}
/** What they typed never replaces the record, so the person taking the meeting is told where the two differ. */
function typedNote(p: Prospect, v: { name: string; email: string; phone: string | null }) {
  const typed = [plainName(v.name) !== p.contactName ? plainName(v.name) : null, v.email.toLowerCase() !== p.email?.toLowerCase() ? v.email : null, v.phone && v.phone !== p.phone ? formatPhone(v.phone) : null].filter(Boolean);
  return typed.length ? `Typed on the booking page, different from this record: ${typed.join(", ")}` : null;
}

/**
 * The database had the last word on a time: somebody else got the same person on another page a moment before. Two
 * meetings with the same people can also each be waiting for the other. Then the database picks one of them (40P01).
 */
const lostRace = (e: unknown) => ["23P01", "40P01"].includes((e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code ?? "");
const taken = (e: unknown): never => {
  throw lostRace(e) ? precondition(TAKEN) : e;
};
const racing = <R>(organizationId: string, fn: (tx: Tx) => Promise<R>) =>
  withSystemTenant({ organizationId, userId: null }, fn).catch(taken);

/** Someone books on the public page. */
export async function bookPublic(slug: string, raw: z.input<typeof publicBookingInput>, affiliate: string | null = null): Promise<{ token: string }> {
  const g = await readGuest(slug, raw);
  const { org } = g;
  const done = await racing(org.id, async (tx) => {
    const ctx = visitorCtx(tx, org.id);
    const { b, t, p } = await seatGuest(ctx, g, affiliate, null);
    // Looked at under the lock, so a price that was just added counts.
    if (t.priceCents) throw conflict(PRICED);
    await settle(ctx, b, org, p, typedNote(p, { name: g.v.name, email: g.v.email, phone: g.phone }));
    return { b, p, ids: await queueNotices(ctx, b, p, t.reminders, await namesOf(tx, b), "booked") };
  });
  scheduleEventProcessing();
  await tellHosts(done.b, `${done.p.contactName ?? done.p.company} booked ${done.b.title}`, whenWords(done.b.startsAt, org.timezone));
  await sendNow(done.ids);
  return { token: signId("meeting", done.b.id) };
}
const PRICED = "The price changed while you were here. Look it over and press the button again.";

// ---- Paid for when booked ----

/**
 * Holds a time while somebody pays for it. The order goes in the same transaction, through `order`, so a hold never
 * exists without one.
 */
export async function holdTime<R>(slug: string, raw: z.input<typeof publicBookingInput>, affiliate: string | null, heldUntil: Date, order: (x: { tx: Tx; org: Guest["org"]; t: BookingType; b: Booking; p: Prospect; phone: string | null }) => Promise<R>): Promise<R> {
  const g = await readGuest(slug, raw);
  const r = await racing(g.org.id, async (tx) => {
    const org = await liveAgency(tx, g.org.id);
    if (!org) throw notFound("Booking page");
    return order({ tx, org, phone: g.phone, ...(await seatGuest(visitorCtx(tx, org.id), g, affiliate, heldUntil)) });
  });
  scheduleEventProcessing();
  return r;
}

/** They didn't pay, and can't any more. */
export const releaseTime = (tx: Tx, organizationId: string, id: string) => tx.update(B).set({ status: "lapsed" }).where(and(eq(B.id, id), eq(B.organizationId, organizationId), eq(B.status, "held")));

/** They paid, so the time is theirs. Null when it was given to somebody else because the payment came in late. */
export async function confirmTime(ctx: Ctx, org: typeof organizations.$inferSelect, id: string, p: Prospect, typed: { name: string; email: string; phone: string | null }): Promise<{ b: Booking; ids: string[] } | null> {
  const mine = and(eq(B.id, id), eq(B.organizationId, org.id));
  const [t] = await ctx.tx.select().from(T).where(inArray(T.id, ctx.tx.select({ id: B.typeId }).from(B).where(mine))).for("update");
  const [b] = await ctx.tx.select().from(B).where(mine).for("update");
  if (!b || !["held", "lapsed"].includes(b.status)) return null;
  if (b.status === "lapsed") {
    if (b.startsAt <= new Date() || !b.hostId) return null;
    const others = await ctx.tx.select({ hostId: B.hostId }).from(B).where(eq(B.withId, b.id));
    await letLapse(ctx.tx, [b.hostId, ...others.flatMap((o) => o.hostId ?? [])], new Date());
    const [{ n }] = await ctx.tx.select({ n: count() }).from(B).where(and(eq(B.slot, b.slot), eq(B.hostId, b.hostId), eq(B.organizationId, org.id), coming(new Date())));
    if (n >= (t?.seats ?? 1)) return null;
  }
  let row: Booking;
  try {
    // On its own, so losing the race for a time that was let go doesn't undo the payment.
    [row] = await ctx.tx.transaction((sub) => sub.update(B).set({ status: "booked", heldUntil: null, prospectId: p.id }).where(mine).returning());
  } catch (e) {
    if (lostRace(e)) return null;
    throw e;
  }
  await settle(ctx, row, org, p, typedNote(p, typed));
  return { b: row, ids: await queueNotices(ctx, row, p, t?.reminders ?? [], await namesOf(ctx.tx, row), "booked") };
}
/** After it's saved: the person taking the meeting hears about it, and the confirmation goes out. */
export async function announcePaid(b: Booking, ids: string[], who: string, paid: string, timezone: string) {
  await tellHosts(b, `${who} booked and paid for ${b.title}`, `${whenWords(b.startsAt, timezone)}. ${paid}.`);
  await sendNow(ids);
}

/** Someone here books a meeting for a prospect. */
const teamBook = defineCommand({
  name: "outbound.bookMeeting",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), typeId: z.uuid(), at: z.iso.datetime({ offset: true }).transform((v) => new Date(v)), textOk: z.boolean().default(false), repeat: repeatInput.nullish() }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    const p = await getProspect(ctx.tx, ctx.actor, v.prospectId);
    const [org] = await ctx.tx.select().from(organizations).where(eq(organizations.id, ctx.actor.organizationId));
    // Booked by the team, so nobody is charged, even when the page has a price.
    const taking: Taking = { at: v.at, timezone: p.timezone ?? org.timezone, answers: [], phone: p.phone, textOk: v.textOk && !!p.phone, source: "team", anyNotice: true };
    const { all, t, skipped } = v.repeat ? await takeSeries(ctx, v.typeId, org, p, taking, v.repeat) : await takeTime(ctx, v.typeId, org, p, taking).then((r) => ({ all: [r.b], t: r.t, skipped: [] as Date[] }));
    const [b] = all;
    // Workflows start once, for the first of them.
    await settle(ctx, b, org, p, all.length > 1 ? `${repeatWords(b.repeats!, b.startsAt, org.timezone)}, ${all.length} meetings through ${formatInTz(all.at(-1)!.startsAt, org.timezone, "MMMM d, yyyy")}` : null);
    return { b, count: all.length, skipped, name: p.contactName ?? p.company, ids: await queueNotices(ctx, b, p, t.reminders, await namesOf(ctx.tx, b), "booked", all) };
  },
});
export async function bookForProspect(actor: Actor, raw: Parameters<typeof teamBook.orThrow>[1]) {
  const r = await teamBook.orThrow(actor, raw).catch(taken);
  await tellHosts(r.b, `${actor.userName} booked you with ${r.name}`, `${whenWords(r.b.startsAt, actor.timezone)}${r.count > 1 ? `, and ${r.count - 1} more after that` : ""}`, actor.userId);
  await sendNow(r.ids);
  return { id: r.b.id, count: r.count, skipped: r.skipped };
}

// ---- Moving and canceling, by the guest or the team ----

export async function meetingByToken(token: string) {
  const id = readSignedId("meeting", token);
  if (!id) return null;
  const db = systemDb();
  const [r] = await db.select({ b: B, org: organizations }).from(B).innerJoin(organizations, eq(organizations.id, B.organizationId)).where(and(eq(B.id, id), inArray(B.status, ["booked", "done", "no_show", "canceled"])));
  if (!r || r.org.deletedAt) return null;
  const [paid] = await db.select({ cents: outboundOrders.totalCents, currency: outboundOrders.currency, lines: outboundOrders.lines, refunded: invoices.amountRefundedCents }).from(outboundOrders).leftJoin(invoices, eq(invoices.id, outboundOrders.invoiceId)).where(and(eq(outboundOrders.bookingId, r.b.id), eq(outboundOrders.organizationId, r.b.organizationId), eq(outboundOrders.status, "paid")));
  const [t] = r.b.typeId ? await db.select({ active: T.active, slug: T.slug, horizonDays: T.horizonDays }).from(T).where(eq(T.id, r.b.typeId)) : [];
  const { b } = r;
  // Only their own: the same person as this one.
  const next = b.seriesId && b.prospectId ? await db.select({ id: B.id, startsAt: B.startsAt, endsAt: B.endsAt }).from(B).where(and(eq(B.seriesId, b.seriesId), eq(B.organizationId, b.organizationId), eq(B.prospectId, b.prospectId), isNull(B.withId), eq(B.status, "booked"), gt(B.endsAt, new Date()), ne(B.id, b.id))).orderBy(asc(B.startsAt)).limit(60) : [];
  return { reach: t ? reachOf(b, t, new Date()) : 0, next: next.map((x) => ({ ...x, token: signId("meeting", x.id) })), repeats: b.repeats ? MEET_EVERY[b.repeats] : null, id: b.id, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt, how: b.how as keyof typeof MEET_HOW, place: b.place, status: b.status, timezone: b.guestTimezone ?? r.org.timezone, host: await namesOf(db as unknown as Tx, b), orgName: r.org.name, orgPhone: r.org.phone, logoUrl: r.org.logoData ? `/api/logo/${r.org.id}` : r.org.logoUrl, phone: b.guestPhone, canMove: !!t && b.status === "booked" && b.startsAt > new Date(), again: t?.active ? t.slug : null, paid: paid ? { total: formatMoney(paid.cents, paid.currency), refunded: paid.refunded ? formatMoney(paid.refunded, paid.currency) : null, terms: paid.lines[0]?.meeting?.terms ?? null } : null };
}

export async function meetingIcs(token: string): Promise<string | null> {
  const m = await meetingByToken(token);
  if (!m || m.status === "canceled") return null;
  // Every date of a repeating meeting, each with its own link.
  return buildIcs(m.orgName, [{ id: m.id, startsAt: m.startsAt, endsAt: m.endsAt, token }, ...m.next].map((x) => ({ uid: `meeting-${x.id}@squall`, start: x.startsAt, end: x.endsAt, summary: `${m.title} with ${m.orgName}`, location: m.how === "phone" ? "Phone call" : m.place, description: `Move or cancel: ${appUrl()}/b/m/${x.token}`, url: m.how === "video" ? m.place : null })));
}

type Change = { cancel: string | null; /** The ones after it in the same series too. */ rest?: boolean } | { moveTo: Date; anyNotice: boolean; rest?: boolean };

async function changeMeeting(ctx: Ctx, id: string, change: Change, by: string | null) {
  // The booking page is always locked before its meetings, so two changes at once can't wait on each other forever.
  if ("moveTo" in change) await ctx.tx.select({ id: T.id }).from(T).where(inArray(T.id, ctx.tx.select({ id: B.typeId }).from(B).where(and(eq(B.id, id), eq(B.organizationId, ctx.actor.organizationId))))).for("update");
  const [one] = change.rest ? await ctx.tx.select({ seriesId: B.seriesId, prospectId: B.prospectId, startsAt: B.startsAt }).from(B).where(and(eq(B.id, id), eq(B.organizationId, ctx.actor.organizationId))) : [];
  const after = one?.seriesId && one.prospectId ? and(eq(B.seriesId, one.seriesId), eq(B.prospectId, one.prospectId), eq(B.status, "booked"), gt(B.startsAt, one.startsAt)) : undefined;
  // Soonest first, so two people changing the same series wait for each other in turn.
  const locked = await ctx.tx.select().from(B).where(and(after ? or(eq(B.id, id), after) : eq(B.id, id), eq(B.organizationId, ctx.actor.organizationId), isNull(B.withId))).orderBy(asc(B.startsAt), asc(B.id)).for("update");
  const b = locked.find((x) => x.id === id);
  if (!b || !["booked", "done", "no_show", "canceled"].includes(b.status) || !b.prospectId) throw notFound("Meeting");
  if (b.status !== "booked") throw precondition(b.status === "canceled" ? "This meeting was already canceled." : "This meeting has already happened.");
  const all = [b, ...locked.filter((x) => x.id !== id)];
  const [p] = await ctx.tx.select().from(outboundProspects).where(eq(outboundProspects.id, b.prospectId));
  const [org] = await ctx.tx.select().from(organizations).where(eq(organizations.id, b.organizationId));
  if ("cancel" in change) {
    await dropReminders(ctx.tx, ...all.map((x) => x.id));
    await ctx.tx.update(B).set({ status: "canceled", cancelReason: change.cancel }).where(inArray(B.id, all.map((x) => x.id)));
    const more = all.length - 1;
    await recordActivity(ctx.tx, ctx.actor, p.id, { kind: "booking", title: `${by ? "Canceled" : "They canceled"} ${b.title}`, detail: [`${whenWords(b.startsAt, org.timezone)}${more ? `, and ${more} after that` : ""}`, change.cancel].filter(Boolean).join("\n") });
    await ctx.emit({ type: "outbound.booking_canceled", entityType: "outbound_prospect", entityId: p.id, payload: { bookingId: b.id, typeId: b.typeId, byGuest: !by } });
    const tz = b.guestTimezone ?? org.timezone;
    const said = await queueMessage(ctx, p, { source: "booking", bookingId: b.id, channel: "email", subject: `Canceled: ${flat(b.title)}, ${more ? "from " : ""}${formatInTz(b.startsAt, tz, "EEE MMM d")}`, body: `Hi {{first_name}},\n\n${more ? `These ${all.length} meetings are canceled: ${flat(b.title)}.\n${all.map((x) => `- ${whenWords(x.startsAt, tz)}`).join("\n")}` : `${flat(b.title)} on ${whenWords(b.startsAt, tz)} is canceled.`}${by && change.cancel ? `\n\n${flat(change.cancel)}` : ""}` });
    return { b, more, stayed: [] as Date[], p, org, ids: "id" in said ? [said.id] : [] };
  }
  const [t] = b.typeId ? await ctx.tx.select().from(T).where(eq(T.id, b.typeId)) : [];
  if (!t) throw precondition("This kind of meeting isn't offered any more. Cancel it and book another.");
  const now = new Date();
  await letLapse(ctx.tx, t.hostIds, now);
  const along = movedAlong(b.startsAt, change.moveTo, org.timezone);
  // Each one steps into a place the next has left, so moving later starts at the end.
  const order = change.moveTo > b.startsAt ? [...all].reverse() : all;
  const moved: Booking[] = [];
  const stayed: Booking[] = [];
  for (const x of order) {
    const at = x.id === b.id ? change.moveTo : along(x.startsAt);
    const free = (await freeTimes(ctx.tx, t, org.timezone, at, new Date(at.getTime() + 60_000), now, { except: x.id, anyNotice: change.anyNotice, reach: change.anyNotice ? A_YEAR : reachOf(x, t, now) })).get(at.getTime());
    const could = free ? (free.on.length ? free.on : free.who) : [];
    // One by itself can go to somebody else. A whole series stays with the same person.
    const hostId = x.hostId && could.includes(x.hostId) ? x.hostId : change.rest && !t.together ? undefined : could[0];
    if (!hostId) {
      if (x.id === b.id) throw precondition(TAKEN);
      stayed.push(x);
      continue;
    }
    // Moving a one-to-one meeting keeps its name and place. Joining a group means taking the group's.
    const { slot, endsAt, ...rest } = await meetingAt(ctx.tx, t, at, hostId);
    // Who's in it can have changed since they booked, so the others are seated again for the new time.
    await ctx.tx.delete(B).where(and(eq(B.withId, x.id), eq(B.organizationId, x.organizationId)));
    const [row] = await ctx.tx.update(B).set({ startsAt: at, endsAt, slot, ...(t.seats > 1 ? rest : {}), hostId, moved: x.moved + 1 }).where(eq(B.id, x.id)).returning();
    if (t.together) await seatOthers(ctx.tx, row, could);
    await doneWaiting(ctx.tx, row);
    if (t.seats > 1 && free!.left <= 1) await fullAgain(ctx.tx, t.id, at);
    moved.push(row);
  }
  await dropReminders(ctx.tx, ...moved.map((x) => x.id));
  const row = moved.find((x) => x.id === b.id)!;
  const soonest = (x: Booking, y: Booking) => x.startsAt.getTime() - y.startsAt.getTime();
  const [mine, still] = [[...moved, ...stayed].sort(soonest), stayed.sort(soonest).map((x) => x.startsAt)];
  await recordActivity(ctx.tx, ctx.actor, p.id, { kind: "booking", title: `${by ? "Moved" : "They moved"} ${b.title}`, detail: [whenWords(b.startsAt, org.timezone), `Now ${whenWords(change.moveTo, org.timezone)}`, moved.length > 1 && `${moved.length - 1} after it moved along`, still.length && `Not moved, because the new time wasn't free: ${andList(still.map((d) => formatInTz(d, org.timezone, "MMM d")))}`].filter(Boolean).join("\n") });
  return { b: row, more: moved.length - 1, stayed: still, p, org, ids: await queueNotices(ctx, mine[0], p, t.reminders, await namesOf(ctx.tx, row), "moved", mine, moved.sort(soonest)) };
}

async function guestChange(token: string, change: Change) {
  const id = readSignedId("meeting", token);
  if (!id) throw notFound("Meeting");
  const [b] = await systemDb().select({ organizationId: B.organizationId, startsAt: B.startsAt, typeId: B.typeId }).from(B).where(eq(B.id, id));
  if (!b) throw notFound("Meeting");
  if (b.startsAt <= new Date()) throw precondition("This meeting has already started. Call us instead.");
  if ("moveTo" in change && b.typeId) await freshCalendars((await systemDb().select({ hostIds: T.hostIds }).from(T).where(eq(T.id, b.typeId)))[0]?.hostIds ?? [], TAKING);
  const r = await racing(b.organizationId, (tx) => changeMeeting(visitorCtx(tx, b.organizationId), id, change, null));
  scheduleEventProcessing();
  const who = r.p.contactName ?? r.p.company;
  const [paid] = "cancel" in change ? await systemDb().select({ cents: outboundOrders.totalCents, currency: outboundOrders.currency, number: outboundOrders.number }).from(outboundOrders).where(and(eq(outboundOrders.bookingId, r.b.id), eq(outboundOrders.organizationId, r.org.id), eq(outboundOrders.status, "paid"))) : [];
  await tellHosts(r.b, "cancel" in change ? `${who} canceled ${r.b.title}` : `${who} moved ${r.b.title}`, "cancel" in change ? [`${whenWords(r.b.startsAt, r.org.timezone)}${r.more ? `, and ${r.more} after that` : ""}`, change.cancel, paid && `They paid ${formatMoney(paid.cents, paid.currency)} (order ${paid.number}). A refund doesn't go out by itself`].filter(Boolean).join(". ") : `Now ${whenWords(r.b.startsAt, r.org.timezone)}`);
  await sendNow(r.ids);
  await tellWaiting(b.organizationId);
}
export const guestCancel = (token: string, reason: string, rest = false) => guestChange(token, { cancel: reason.trim().slice(0, 500) || null, rest });
export const guestMove = (token: string, at: string) => {
  const moveTo = new Date(at);
  if (Number.isNaN(moveTo.getTime())) throw invalid("Pick a time");
  return guestChange(token, { moveTo, anyNotice: false });
};

const teamChange = defineCommand({
  name: "outbound.changeMeeting",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), moveTo: z.iso.datetime({ offset: true }).optional(), cancel: z.string().trim().max(500).optional(), rest: z.boolean().default(false) }).refine((v) => (v.moveTo === undefined) !== (v.cancel === undefined), "Move it or cancel it"),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    const r = await changeMeeting(ctx, v.id, v.moveTo ? { moveTo: new Date(v.moveTo), anyNotice: true, rest: v.rest } : { cancel: v.cancel || null, rest: v.rest }, ctx.actor.userId ?? "team");
    return { b: r.b, more: r.more, stayed: r.stayed, name: r.p.contactName ?? r.p.company, ids: r.ids };
  },
});
export async function changeMeetingByTeam(actor: Actor, raw: Parameters<typeof teamChange.orThrow>[1]) {
  const r = await teamChange.orThrow(actor, raw).catch(taken);
  const and = r.more ? `, and ${r.more} after that` : "";
  await tellHosts(r.b, raw.moveTo ? `${actor.userName} moved ${r.b.title} with ${r.name}` : `${actor.userName} canceled ${r.b.title} with ${r.name}`, `${raw.moveTo ? "Now " : ""}${whenWords(r.b.startsAt, actor.timezone)}${and}`, actor.userId);
  await sendNow(r.ids);
  await tellWaiting(actor.organizationId);
  return { changed: r.more + 1, stayed: r.stayed };
}

const NOT_ALL = "Other people's prospects are in this meeting too. Ask whoever hosts it.";

/** Calls off a whole group meeting. Everybody in it gets the same email as when one person is canceled. */
const sessionCancel = defineCommand({
  name: "outbound.cancelGroup",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), reason: z.string().trim().max(500).default(""), /** Keep the time closed, so nobody books it again. */ close: z.boolean().default(false) }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    const org = ctx.actor.organizationId;
    const [one] = await ctx.tx.select().from(B).where(and(eq(B.id, v.id), eq(B.organizationId, org)));
    if (!one || !isGroupSlot(one.slot) || !one.hostId) throw notFound("Meeting");
    // Nobody can take a place while it's being called off.
    if (one.typeId) await ctx.tx.select({ id: T.id }).from(T).where(eq(T.id, one.typeId)).for("update");
    const all = await ctx.tx.select({ id: B.id }).from(B).where(and(eq(B.slot, one.slot), eq(B.hostId, one.hostId), eq(B.organizationId, org), eq(B.status, "booked"))).orderBy(asc(B.createdAt)).for("update");
    if (!all.length) throw precondition("This meeting was already canceled.");
    await assertTheirs(ctx.tx, ctx.actor, all, NOT_ALL);
    // Somebody paying for a place right now can't have one any more.
    const paying = await ctx.tx.update(B).set({ status: "lapsed" }).where(and(eq(B.slot, one.slot), eq(B.hostId, one.hostId), eq(B.organizationId, org), eq(B.status, "held"))).returning({ id: B.id });
    const ids: string[] = [];
    for (const b of all) ids.push(...(await changeMeeting(ctx, b.id, { cancel: v.reason || null }, ctx.actor.userId ?? "team")).ids);
    if (v.close) await ctx.tx.insert(B).values({ organizationId: org, hostId: one.hostId, title: `${one.title}, canceled`, startsAt: one.startsAt, endsAt: one.endsAt, status: "blocked", source: "team" });
    // Somebody else can still hold a group at that time, and people can wait for a place in that one.
    const [other] = v.close && one.typeId ? await ctx.tx.select({ id: B.id }).from(B).where(and(eq(B.slot, one.slot), eq(B.organizationId, org), coming(new Date()))).limit(1) : [];
    return { ids, people: all.length, paying: paying.map((x) => x.id), over: v.close && one.typeId && !other ? { typeId: one.typeId, at: one.startsAt } : null };
  },
});
export async function cancelGroup(actor: Actor, raw: Parameters<typeof sessionCancel.orThrow>[1]) {
  const r = await sessionCancel.orThrow(actor, raw);
  if (r.paying.length) await (await import("./orders")).closePayPages(actor.organizationId, r.paying);
  // The first few go now. The timer sends the rest within a minute, so nobody waits on a hundred emails.
  await sendNow(r.ids.slice(0, 10));
  if (r.over) await (await import("./waitlist")).endWaiting(actor.organizationId, r.over.typeId, r.over.at, raw.reason ?? "");
  else await tellWaiting(actor.organizationId);
  return { people: r.people };
}

async function markMeeting({ tx, actor, emit }: Ctx, b: Booking, status: "done" | "no_show") {
  if (!b.prospectId || b.status === status) return;
  await tx.update(B).set({ status }).where(eq(B.id, b.id));
  await dropReminders(tx, b.id);
  await recordActivity(tx, actor, b.prospectId, { kind: "booking", title: status === "done" ? `Showed up for ${b.title}` : `Didn't show up for ${b.title}` });
  await emit({ type: status === "done" ? "outbound.meeting_done" : "outbound.no_show", entityType: "outbound_prospect", entityId: b.prospectId, payload: { bookingId: b.id, typeId: b.typeId } });
}

/** Marks their last meeting that has started, from a workflow. Null when there isn't one that's still open. */
export async function markLastMeeting(ctx: Ctx, prospectId: string, status: "done" | "no_show", now: Date): Promise<string | null> {
  const [b] = await ctx.tx.select().from(B).where(and(eq(B.organizationId, ctx.actor.organizationId), eq(B.prospectId, prospectId), eq(B.status, "booked"), lte(B.startsAt, now))).orderBy(desc(B.startsAt)).limit(1).for("update");
  if (b) await markMeeting(ctx, b, status);
  return b?.title ?? null;
}

/** After the meeting: did they show up? */
export const finishMeeting = defineCommand({
  name: "outbound.finishMeeting",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), status: z.enum(["done", "no_show"]) }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    const [b] = await ctx.tx.select().from(B).where(and(eq(B.id, v.id), eq(B.organizationId, ctx.actor.organizationId))).for("update");
    if (!b || !b.prospectId || !["booked", "done", "no_show"].includes(b.status)) throw notFound("Meeting");
    if (b.startsAt > new Date()) throw precondition("It hasn't started yet.");
    await markMeeting(ctx, b, v.status);
  },
});

/** After a group: everybody not marked yet showed up. */
export const finishGroup = defineCommand({
  name: "outbound.finishGroup",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    const org = ctx.actor.organizationId;
    const [one] = await ctx.tx.select().from(B).where(and(eq(B.id, v.id), eq(B.organizationId, org)));
    if (!one || !isGroupSlot(one.slot) || !one.hostId) throw notFound("Meeting");
    if (one.startsAt > new Date()) throw precondition("It hasn't started yet.");
    const rest = await ctx.tx.select().from(B).where(and(eq(B.slot, one.slot), eq(B.hostId, one.hostId), eq(B.organizationId, org), eq(B.status, "booked"))).for("update");
    await assertTheirs(ctx.tx, ctx.actor, rest.map((b) => b.id), NOT_ALL);
    for (const b of rest) await markMeeting(ctx, b, "done");
    return { people: rest.length };
  },
});

// ---- Blocked time ----

export const blockTime = defineCommand({
  name: "outbound.blockTime",
  permission: "leads.edit",
  input: z.object({ title: z.string().trim().max(100).optional(), startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)), endsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)) }).refine((v) => v.endsAt > v.startsAt && v.endsAt.getTime() - v.startsAt.getTime() <= 60 * 86400_000, "The end must be after the start"),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (!actor.userId) throw precondition("Sign in to block your own time.");
    await letLapse(tx, [actor.userId], new Date());
    const [clash] = await tx.select({ title: B.title, status: B.status }).from(B).where(and(eq(B.hostId, actor.userId), inUse(new Date()), lt(B.startsAt, v.endsAt), gt(B.endsAt, v.startsAt))).limit(1);
    if (clash?.status === "held") throw precondition(`Somebody is paying for "${clash.title}" at that time right now. Try again in a little while.`);
    if (clash) throw precondition(`You already have "${clash.title}" then. Move it first.`);
    await tx.insert(B).values({ organizationId: actor.organizationId, hostId: actor.userId, title: v.title || "Blocked", startsAt: v.startsAt, endsAt: v.endsAt, status: "blocked", source: "team" });
  },
});

export const unblockTime = defineCommand({
  name: "outbound.unblockTime",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.delete(B).where(and(eq(B.id, id), eq(B.organizationId, actor.organizationId), eq(B.status, "blocked"), isNull(B.withId)));
  },
});

// ---- Lists ----

const listed = { id: B.id, title: B.title, startsAt: B.startsAt, endsAt: B.endsAt, how: B.how, place: B.place, status: B.status, answers: B.answers, cancelReason: B.cancelReason, typeId: B.typeId, slot: B.slot, seriesId: B.seriesId, repeats: B.repeats, hostId: B.hostId, host: user.name, /** Who else hosts it. */ others: sql<{ id: string; name: string }[]>`(select coalesce(json_agg(json_build_object('id', u.id, 'name', u.name) order by u.name), '[]') from outbound_bookings w join "user" u on u.id = w.host_id where w.with_id = ${B}.id)`, /** Paid for online when it was booked. */ paid: sql<{ orderId: string; cents: number; currency: string } | null>`(select json_build_object('orderId', o.id, 'cents', o.total_cents, 'currency', o.currency) from outbound_orders o where o.booking_id = ${B}.id and o.organization_id = ${B}.organization_id and o.status = 'paid' limit 1)`, prospectId: B.prospectId, company: outboundProspects.company, contactName: outboundProspects.contactName, phone: sql<string | null>`coalesce(${B.guestPhone}, ${outboundProspects.phone})` };
export const listBookings = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const base = () => tx.select(listed).from(B).leftJoin(outboundProspects, eq(outboundProspects.id, B.prospectId)).leftJoin(user, eq(user.id, B.hostId));
    const mine = and(eq(B.organizationId, actor.organizationId), isNull(B.withId));
    const now = new Date();
    return {
      upcoming: await base().where(and(mine, inArray(B.status, ["booked", "blocked"]), gt(B.endsAt, now))).orderBy(asc(B.startsAt), asc(B.createdAt)).limit(1000),
      past: await base().where(and(mine, inArray(B.status, ["booked", "done", "no_show", "canceled"]), sql`(${B.status} = 'canceled' or ${B.endsAt} <= ${now.toISOString()})`, gt(B.startsAt, new Date(now.getTime() - 60 * 86400_000)))).orderBy(desc(B.startsAt), asc(B.createdAt)).limit(500),
    };
  });

/** What's coming up with them. A repeating meeting is there once. */
export const prospectMeetings = async (tx: Tx, organizationId: string, prospectId: string) => onceEach(await tx.select(listed).from(B).leftJoin(outboundProspects, eq(outboundProspects.id, B.prospectId)).leftJoin(user, eq(user.id, B.hostId)).where(and(eq(B.organizationId, organizationId), eq(B.prospectId, prospectId), eq(B.status, "booked"), gt(B.endsAt, new Date()))).orderBy(asc(B.startsAt)).limit(200)).slice(0, 10);

/** One person's meetings, for the calendar link on their phone. */
export const meetingsForFeed = (userId: string, organizationId: string, from: Date, to: Date) =>
  systemDb().select(listed).from(B).leftJoin(outboundProspects, eq(outboundProspects.id, B.prospectId)).leftJoin(user, eq(user.id, B.hostId)).where(and(eq(B.organizationId, organizationId), or(eq(B.hostId, userId), sql`exists (select 1 from outbound_bookings w where w.with_id = ${B}.id and w.host_id = ${userId})`), eq(B.status, "booked"), gte(B.startsAt, from), lt(B.startsAt, to))).orderBy(asc(B.startsAt), asc(B.createdAt)).limit(2000);

export const isTaken = (e: unknown) => e instanceof DomainError && e.message === TAKEN;
