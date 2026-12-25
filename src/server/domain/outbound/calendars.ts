import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { calendarLinks, memberships, organizations } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { calendarAddress, fetchCalendar } from "@/server/integrations/calendar-fetch";
import { decrypt, encrypt } from "@/server/security/crypto";
import { rateLimit } from "@/server/security/rate-limit";
import { appUrl } from "@/lib/app-url";
import { CalendarProblem, ownerOf, readBusy, type BusyRead } from "@/lib/calendar-busy";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { forbidden, invalid, notFound, precondition } from "../_core/errors";
import { notifyUser } from "../notifications";
import { agencyQuery, assertAgency, isLiveAgency } from "./gate";
import { plainName } from "./intake";

/**
 * Calendars people keep elsewhere. Booking pages don't offer a time when the person taking the meeting is busy in one
 * of theirs. Each person adds their own, by its private address, and only the busy times are kept.
 */

const C = calendarLinks;
const DAY = 86400_000;
/** Booking pages reach 180 days ahead at most. */
const AHEAD = 183;
const MOST = 5;

type Read = ({ ok: true } & BusyRead) | { ok: false; why: string };
const open = (stored: string): string | null => {
  try {
    return decrypt(stored);
  } catch {
    return null;
  }
};
async function readCalendar(url: string | null, timezone: string, now: Date): Promise<Read> {
  if (!url) return { ok: false, why: "The saved address can't be read any more. Connect it again." };
  const got = await fetchCalendar(url);
  if (!got.ok) return got;
  try {
    const r = readBusy(got.text, { from: new Date(now.getTime() - DAY), to: new Date(now.getTime() + AHEAD * DAY), timezone, email: ownerOf(url) });
    return { ok: true, ...r, name: plainName(r.name) || null };
  } catch (e) {
    if (!(e instanceof CalendarProblem)) console.error("calendar", e instanceof Error ? e.name : "");
    return { ok: false, why: e instanceof CalendarProblem ? e.message : "This calendar couldn't be read." };
  }
}

const mine = (actor: Actor) => and(eq(C.organizationId, actor.organizationId), eq(C.userId, actor.userId!));

/** Your own calendars. The address itself never comes back. */
export const myCalendars = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) => tx.select({ id: C.id, host: C.host, name: C.name, unread: C.unread, readAt: C.readAt, error: C.error }).from(C).where(mine(actor)).orderBy(asc(C.createdAt)));

/** Who has a calendar connected, for whoever sets up the booking pages. */
export const connectedHosts = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => (await tx.selectDistinct({ id: C.userId }).from(C).where(eq(C.organizationId, actor.organizationId))).map((r) => r.id));

const saveCalendar = defineCommand({
  name: "outbound.addCalendar",
  permission: "leads.view",
  input: z.object({ url: z.string(), host: z.string(), name: z.string().nullable(), busy: z.array(z.tuple([z.number(), z.number()])), unread: z.number().int() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (!actor.userId) throw forbidden();
    // One at a time per person, so two quick taps can't add the same one twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`calendars:${actor.userId}`}))`);
    const have = await tx.select({ url: C.url }).from(C).where(mine(actor));
    if (have.length >= MOST) throw precondition(`You can connect up to ${MOST} calendars. Remove one first.`);
    if (have.some((h) => open(h.url) === v.url)) throw precondition("That calendar is already connected.");
    const now = new Date();
    const [r] = await tx.insert(C).values({ organizationId: actor.organizationId, userId: actor.userId, url: encrypt(v.url), host: v.host, name: v.name, busy: v.busy, unread: v.unread, checkedAt: now, readAt: now }).returning({ id: C.id });
    return r;
  },
});

/** Reads the calendar first, so a wrong address is caught while the person is still looking at it. */
export async function addCalendar(actor: Actor, raw: string): Promise<{ id: string }> {
  await agencyQuery(actor, "leads.view", async () => null);
  const bad = (why: string) => invalid(why, { url: [why] });
  const url = calendarAddress(String(raw).slice(0, 1200));
  if (!url) throw bad("Paste the whole address. It starts with https:// or webcal://.");
  const host = new URL(url).hostname.toLowerCase();
  if (host === new URL(appUrl()).hostname) throw bad("That's your Squall calendar, which already counts. Paste the address of your own calendar.");
  if (!(await rateLimit(`calendar:${actor.userId}`, 20, 3600))) throw precondition("That's a lot of tries. Wait an hour and try again.");
  const r = await readCalendar(url, actor.timezone, new Date());
  if (!r.ok) throw bad(r.why);
  return saveCalendar.orThrow(actor, { url, host: host.replace(/^www\./, ""), name: r.name, busy: r.busy, unread: r.unread });
}

export const removeCalendar = defineCommand({
  name: "outbound.removeCalendar",
  permission: "leads.view",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const gone = await tx.delete(C).where(and(eq(C.id, id), mine(actor))).returning({ id: C.id });
    if (!gone.length) throw notFound("Calendar");
  },
});

/** What these people have on, from every calendar they connected. */
export const calendarBusy = async (tx: Tx, userIds: string[]) => (userIds.length ? tx.select({ userId: C.userId, busy: C.busy }).from(C).where(inArray(C.userId, userIds)) : []);

const TELL_AFTER = 6 * 3600_000;
/**
 * Reads calendars again that haven't been looked at for a while. Claimed first, so many visitors at once cause one
 * read. When a calendar can't be read, the busy times from last time stay.
 */
export async function refreshCalendars(o: { olderThan: number; userIds?: string[]; limit?: number }, now = new Date()): Promise<number> {
  const db = systemDb();
  // Somebody who left takes their calendar with them.
  if (!o.userIds) await db.delete(C).where(sql`not exists (select 1 from memberships m where m.organization_id = ${C.organizationId} and m.user_id = ${C.userId} and m.status = 'active')`);
  const due = await db
    .select({ id: C.id, org: organizations })
    .from(C)
    .innerJoin(organizations, eq(organizations.id, C.organizationId))
    .innerJoin(memberships, and(eq(memberships.organizationId, C.organizationId), eq(memberships.userId, C.userId), eq(memberships.status, "active")))
    .where(and(lt(C.checkedAt, new Date(now.getTime() - o.olderThan)), o.userIds ? inArray(C.userId, o.userIds) : undefined))
    .orderBy(asc(C.checkedAt))
    .limit(o.limit ?? 10);
  const done = await Promise.all(
    due.map(async ({ id, org }) => {
      if (!isLiveAgency(org)) return 0;
      const [c] = await db.update(C).set({ checkedAt: now }).where(and(eq(C.id, id), lt(C.checkedAt, new Date(now.getTime() - o.olderThan)))).returning();
      if (!c) return 0;
      const r = await readCalendar(open(c.url), org.timezone, now);
      if (r.ok) {
        await db.update(C).set({ busy: r.busy, unread: r.unread, name: r.name ?? c.name, readAt: now, error: null, toldAt: null }).where(eq(C.id, id));
        return 1;
      }
      const tell = !c.toldAt && now.getTime() - c.readAt.getTime() > TELL_AFTER;
      await db.update(C).set({ error: r.why, ...(tell ? { toldAt: now } : {}) }).where(eq(C.id, id));
      if (tell) await notifyUser(c.organizationId, c.userId, { type: "outbound.booked", title: "Squall can't read your calendar", body: `${r.why} People may be able to book over your other plans until it's connected again.`, link: "/outbound/bookings#busy" });
      return 0;
    }),
  );
  return done.reduce<number>((a, b) => a + b, 0);
}

/** Just before times are shown or taken. Never holds a visitor up for long: after a few seconds the last known times count. */
export async function freshCalendars(userIds: string[], olderThan: number) {
  if (!userIds.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([refreshCalendars({ olderThan, userIds, limit: 20 }).catch((e) => console.error("calendars", e instanceof Error ? e.name : "")), new Promise((r) => (timer = setTimeout(r, 4000)))]);
  clearTimeout(timer);
}
