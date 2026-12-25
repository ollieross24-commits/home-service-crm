import "server-only";
import { z } from "zod";
import { and, asc, count, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { organizations, outboundBookingTypes, outboundBookings, outboundProspects, outboundWaitlist } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { readSignedId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { validZone } from "@/lib/booking-slots";
import { formatInTz } from "@/lib/dates";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { flat, letLapse, placesAt, publicBookingInput, sendNow, typeBySlug, whenWords, type BookingType } from "./bookings";
import { agencyQuery, assertAgency, liveAgency, recordActivity, visitorCtx, type Prospect } from "./gate";
import { fromAd, intakeProspect } from "./intake";
import { queueMessage } from "./messages";

/**
 * Waiting for a place in a group meeting that's full. When one opens, everybody waiting gets an email, and the first
 * to book it has it. Nobody's place is held for them: that would need a timer that's always on time.
 *
 * Locks go person, booking page, waitlist, like everywhere else a place is taken, so two of these never wait for each
 * other.
 */
const W = outboundWaitlist;
const T = outboundBookingTypes;
const B = outboundBookings;
const P = outboundProspects;

const MOST_WAITING = 100;
/** Emails about one time, for one person. A place that keeps opening and closing stops there. */
const MOST_TOLD = 5;

const waitUrl = (id: string) => `${appUrl()}/b/w/${signId("waitlist", id)}`;
const here = (typeId: string, at: Date) => and(eq(W.typeId, typeId), eq(W.startsAt, at), isNull(W.ended));

// ---- By the person waiting ----

/** There's nothing to wait for: it opened up, or it can't be booked any more. */
class NoWait extends Error {}
export const isNoWait = (e: unknown): e is Error => e instanceof NoWait;

export const waitInput = publicBookingInput.pick({ at: true, timezone: true, name: true, company: true, email: true, click: true });

/** Puts somebody on the list. What it answers never says whether that address was on it already, or has a place. */
export async function joinWaitlist(slug: string, raw: z.input<typeof waitInput>, affiliate: string | null = null): Promise<void> {
  const v = waitInput.parse(raw);
  const f = await typeBySlug(systemDb() as unknown as Tx, slug);
  if (!f?.t.waitlist) throw notFound("Booking page");
  const { org } = f;
  const tz = validZone(v.timezone) ? v.timezone : org.timezone;
  const ad = await fromAd(org.id, v.click, `/b/${f.t.slug}`);
  const now = new Date();
  const ids = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const ctx = visitorCtx(tx, org.id);
    // By email only: the answer goes there, so it has to be the address they typed.
    const { prospect: p } = await intakeProspect(ctx, { name: v.name, company: v.company, email: v.email, timezone: tz, source: `Booking page: ${f.t.name}`, consentNote: `Asked for a place in ${f.t.name}`, affiliate, ad });
    const [t] = await tx.select().from(T).where(and(eq(T.id, f.t.id), eq(T.organizationId, org.id))).for("update");
    if (!t?.active || !t.waitlist) throw notFound("Booking page");
    await letLapse(tx, t.hostIds, now);
    const left = await placesAt(tx, t, org.timezone, v.at, now);
    if (left === undefined) throw new NoWait("That time can't be booked any more. Pick another one.");
    if (left > 0) throw new NoWait("A place just opened at that time. Pick it again to book it.");
    const [has] = await tx.select({ id: B.id }).from(B).where(and(eq(B.typeId, t.id), eq(B.startsAt, v.at), eq(B.prospectId, p.id), eq(B.status, "booked"))).limit(1);
    const [waits] = await tx.select({ id: W.id }).from(W).where(and(here(t.id, v.at), eq(W.prospectId, p.id))).limit(1);
    if (has || waits) return [];
    const [{ n }] = await tx.select({ n: count() }).from(W).where(here(t.id, v.at));
    if (n >= MOST_WAITING) throw precondition("The waitlist for that time is full too. Pick another one.");
    const [w] = await tx.insert(W).values({ organizationId: org.id, typeId: t.id, prospectId: p.id, startsAt: v.at, timezone: tz }).returning();
    await recordActivity(tx, ctx.actor, p.id, { kind: "booking", title: `Joined the waitlist for ${t.name}`, detail: whenWords(v.at, org.timezone), link: "/outbound/bookings" });
    const said = await queueMessage(ctx, p, {
      source: "booking",
      channel: "email",
      subject: `On the waitlist: ${flat(t.name)}, ${formatInTz(v.at, tz, "EEE MMM d, h:mm a")}`,
      body: `Hi {{first_name}},\n\nYou're on the waitlist for ${flat(t.name)}.\n${whenWords(v.at, tz)}\n\nIf a place opens, you and everybody else waiting get an email. The first to take it has it.\n\nSee where it stands, or take yourself off the list: ${waitUrl(w.id)}`,
    });
    return "id" in said ? [said.id] : [];
  });
  scheduleEventProcessing();
  await sendNow(ids);
}

export type WaitState = "waiting" | "open" | "closed" | "over" | "booked" | "left" | "removed" | "canceled";

/** What the link in their emails shows. */
export async function waitByToken(token: string) {
  const id = readSignedId("waitlist", token);
  if (!id) return null;
  const db = systemDb() as unknown as Tx;
  const [r] = await db.select({ w: W, t: T, p: { id: P.id, unchecked: P.unchecked } }).from(W).innerJoin(T, eq(T.id, W.typeId)).innerJoin(P, eq(P.id, W.prospectId)).where(eq(W.id, id));
  const org = r ? await liveAgency(db, r.w.organizationId) : null;
  if (!r || !org) return null;
  const { w, t, p } = r;
  const now = new Date();
  const left = w.ended || !t.active ? undefined : await placesAt(db, t, org.timezone, w.startsAt, now);
  const state: WaitState = w.ended ?? (w.startsAt <= now ? "over" : left === undefined ? "closed" : left > 0 ? "open" : "waiting");
  // Their details are only filled in for them when the address on record isn't just something a visitor typed.
  const known = p.unchecked.includes("email") ? "" : `&p=${signId("book", p.id)}`;
  return { state, title: t.name, startsAt: w.startsAt, timezone: w.timezone, take: `/b/${t.slug}?at=${encodeURIComponent(w.startsAt.toISOString())}${known}`, again: t.active ? `/b/${t.slug}` : null, paid: t.priceCents > 0, org: { name: org.name, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl } };
}

export async function leaveWaitlist(token: string): Promise<void> {
  const id = readSignedId("waitlist", token);
  if (!id) throw notFound("Waitlist");
  const [w] = await systemDb().select({ org: W.organizationId }).from(W).where(eq(W.id, id));
  if (!w) throw notFound("Waitlist");
  await withSystemTenant({ organizationId: w.org, userId: null }, (tx) => takeOff(tx, { organizationId: w.org, userId: null }, id, "left"));
}

async function takeOff(tx: Tx, actor: Pick<Actor, "organizationId" | "userId">, id: string, ended: "left" | "removed") {
  const [w] = await tx.update(W).set({ ended }).where(and(eq(W.id, id), eq(W.organizationId, actor.organizationId), isNull(W.ended))).returning();
  if (!w) return;
  const [t] = await tx.select({ name: T.name }).from(T).where(eq(T.id, w.typeId));
  await recordActivity(tx, actor, w.prospectId, { kind: "booking", title: `${ended === "left" ? "Left" : "Taken off"} the waitlist for ${t.name}` });
}

// ---- When a place opens ----

type Time = { organizationId: string; typeId: string; at: Date };

/**
 * Looks at every time people wait for, soonest first, and tells them when there's a place. Runs on the timer and right
 * after somebody cancels or moves.
 */
export async function tellWaiting(now = new Date(), organizationId?: string): Promise<number> {
  const db = systemDb();
  const times = await db
    .select({ organizationId: W.organizationId, typeId: W.typeId, at: W.startsAt, due: sql<boolean>`bool_or(${W.toldAt} is null and ${W.told} < ${MOST_TOLD})`, told: sql<boolean>`bool_or(${W.toldAt} is not null)` })
    .from(W)
    .where(and(isNull(W.ended), gt(W.startsAt, now), organizationId ? eq(W.organizationId, organizationId) : undefined))
    .groupBy(W.organizationId, W.typeId, W.startsAt)
    .having(sql`bool_or(${W.toldAt} is not null or ${W.told} < ${MOST_TOLD})`)
    .orderBy(asc(W.startsAt))
    .limit(100);
  const stopAt = Date.now() + 8_000;
  const orgs = new Map<string, typeof organizations.$inferSelect | null>();
  const types = new Map<string, BookingType | undefined>();
  const ids: string[] = [];
  for (const x of times) {
    if (Date.now() > stopAt) break;
    try {
      if (!orgs.has(x.organizationId)) orgs.set(x.organizationId, await liveAgency(db as unknown as Tx, x.organizationId));
      if (!types.has(x.typeId)) types.set(x.typeId, (await db.select().from(T).where(eq(T.id, x.typeId)))[0]);
      const [org, t] = [orgs.get(x.organizationId), types.get(x.typeId)];
      if (!org || !t?.active) continue;
      const left = await placesAt(db as unknown as Tx, t, org.timezone, x.at, now);
      if (left && x.due) ids.push(...(await tell(org, t, x, now)));
      else if (left === 0 && x.told) await db.update(W).set({ toldAt: null }).where(here(x.typeId, x.at));
    } catch (e) {
      console.error("waitlist", e);
    }
  }
  // The first few go now, and the timer sends the rest within a minute.
  await sendNow(ids.slice(0, 10));
  return ids.length;
}

/** Everybody waiting for this time, each with their record locked first so it can't be somebody who's booking right now. */
async function waiters(tx: Tx, x: Time) {
  const people = await tx.select({ id: W.prospectId }).from(W).where(and(here(x.typeId, x.at), eq(W.organizationId, x.organizationId)));
  if (!people.length) return new Map<string, Prospect>();
  return new Map((await tx.select().from(P).where(and(inArray(P.id, people.map((p) => p.id)), eq(P.organizationId, x.organizationId))).orderBy(asc(P.id)).for("key share")).map((p) => [p.id, p]));
}

const tell = (org: typeof organizations.$inferSelect, t: BookingType, x: Time, now: Date) =>
  withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const people = await waiters(tx, x);
    const rows = await tx.update(W).set({ toldAt: now, told: sql`${W.told} + 1` }).where(and(here(t.id, x.at), isNull(W.toldAt), lt(W.told, MOST_TOLD), inArray(W.prospectId, [...people.keys()]))).returning();
    const ids: string[] = [];
    // Two records that were merged can leave somebody on the list twice.
    for (const w of rows.filter((r, i) => rows.findIndex((y) => y.prospectId === r.prospectId) === i).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      const said = await queueMessage(visitorCtx(tx, org.id), people.get(w.prospectId)!, {
        source: "booking",
        channel: "email",
        subject: `A place opened: ${flat(t.name)}, ${formatInTz(x.at, w.timezone, "EEE MMM d, h:mm a")}`,
        body: `Hi {{first_name}},\n\nA place opened in ${flat(t.name)}.\n${whenWords(x.at, w.timezone)}\n\nTake it here: ${waitUrl(w.id)}\n\nEverybody waiting gets this email, and the first to ${t.priceCents ? "pay for it" : "take it"} has the place. Can't come any more? The same link takes you off the list.`,
      });
      if ("id" in said) ids.push(said.id);
    }
    return ids;
  });

/** The meeting they're waiting for isn't happening. */
export async function endWaiting(organizationId: string, typeId: string, at: Date, reason: string): Promise<void> {
  const ids = await withSystemTenant({ organizationId, userId: null }, async (tx) => {
    const people = await waiters(tx, { organizationId, typeId, at });
    if (!people.size) return [];
    const [t] = await tx.select({ name: T.name }).from(T).where(eq(T.id, typeId));
    const rows = await tx.update(W).set({ ended: "canceled" }).where(and(here(typeId, at), inArray(W.prospectId, [...people.keys()]))).returning();
    const out: string[] = [];
    for (const w of rows) {
      const said = await queueMessage(visitorCtx(tx, organizationId), people.get(w.prospectId)!, { source: "booking", channel: "email", subject: `Canceled: ${flat(t.name)}, ${formatInTz(at, w.timezone, "EEE MMM d")}`, body: `Hi {{first_name}},\n\n${flat(t.name)} on ${whenWords(at, w.timezone)} is canceled, so you're off the waitlist.${reason.trim() ? `\n\n${flat(reason.trim())}` : ""}` });
      if ("id" in said) out.push(said.id);
    }
    return out;
  });
  await sendNow(ids.slice(0, 10));
}

// ---- For the team ----

export const listWaiting = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) =>
    tx
      .select({ id: W.id, typeId: W.typeId, startsAt: W.startsAt, toldAt: W.toldAt, prospectId: W.prospectId, contactName: P.contactName, company: P.company })
      .from(W)
      .innerJoin(P, eq(P.id, W.prospectId))
      .where(and(eq(W.organizationId, actor.organizationId), isNull(W.ended), gt(W.startsAt, new Date())))
      .orderBy(asc(W.startsAt), asc(W.createdAt))
      .limit(1000),
  );

export const removeWaiting = defineCommand({
  name: "outbound.removeWaiting",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await takeOff(tx, actor, id, "removed");
  },
});
