import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { calendarLinks, memberships, notifications, organizations, outboundBookings } from "@/server/db/schema";
import { addCalendar, bookPublic, connectedHosts, guestMove, moveSlots, myCalendars, publicSlots, refreshCalendars, removeCalendar, saveBookingType } from "@/server/domain/outbound";
import { calendarAddress, openCalendar, setCalendarOpenerForTests, type CalendarAnswer } from "@/server/integrations/calendar-fetch";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const DAY = 86400_000;
const EVERY_DAY = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "12:00"]]])) as { mon: [string, string][] };
const URL1 = "https://calendar.google.com/calendar/ical/pat%40x.test/private-0a1b/basic.ics";
let answer: CalendarAnswer = { ok: false, why: "nothing" };
let asked: string[] = [];
beforeEach(() => {
  asked = [];
  setCalendarOpenerForTests(async (u) => (asked.push(u), answer));
});
afterEach(() => setCalendarOpenerForTests(null));
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const cal = (...at: [string, number][]): CalendarAnswer => ({ ok: true, text: ["BEGIN:VCALENDAR", "X-WR-CALNAME:Pat's <b>calendar</b>", ...at.flatMap(([start, minutes], i) => ["BEGIN:VEVENT", `UID:${i}@google.com`, "SUMMARY:Dentist", `DTSTART:${stamp(new Date(start))}`, `DTEND:${stamp(new Date(new Date(start).getTime() + minutes * 60_000))}`, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n") });

async function page(hosts: "one" | "two" = "one") {
  const { actor } = await createAgency();
  const other = hosts === "two" ? (await addMember(actor, "admin", "Sam Second")).actor : null;
  const { id, slug } = await saveBookingType.orThrow(actor, { name: "Intro call", minutes: 60, stepMinutes: 60, how: "phone", hostIds: [actor.userId!, ...(other ? [other.userId!] : [])], hours: EVERY_DAY, noticeHours: 0, horizonDays: 60, questions: [], reminders: [], active: true });
  const from = new Date(Math.floor(Date.now() / DAY) * DAY + 3 * DAY);
  const range = [from.toISOString(), new Date(from.getTime() + 2 * DAY).toISOString()] as const;
  return { actor, other, id, slug, range, slots: () => publicSlots(slug, ...range) };
}
const book = (slug: string, at: string) => bookPublic(slug, { at, name: "Gail Guest", email: `g${Math.random().toString(36).slice(2)}@x.test`, phone: "9025550123" });
/** As if nobody had looked at the calendars for a while. */
const age = (userId: string, ms: number) => systemDb().update(calendarLinks).set({ checkedAt: new Date(Date.now() - ms) }).where(eq(calendarLinks.userId, userId));

describe("calendars kept elsewhere", () => {
  it("keeps busy times off the booking page, and shows nothing else about them", async () => {
    const s = await page();
    const before = await s.slots();
    expect(before.length).toBeGreaterThan(3);
    answer = cal([before[1], 30]);
    await addCalendar(s.actor, URL1);
    expect(await s.slots()).toEqual(before.filter((x) => x !== before[1]));
    await expect(book(s.slug, before[1])).rejects.toThrow();
    const [mine] = await myCalendars(s.actor);
    expect(mine).toMatchObject({ host: "calendar.google.com", name: "Pat's bcalendar/b", error: null });
    expect(JSON.stringify(mine)).not.toContain("private-0a1b");
    const [row] = await systemDb().select().from(calendarLinks).where(eq(calendarLinks.id, mine.id));
    expect(row.url).not.toContain("private");
    expect(JSON.stringify(row)).not.toContain("Dentist");
    await removeCalendar.orThrow(s.actor, { id: mine.id });
    expect(await s.slots()).toEqual(before);
  });

  it("gives the meeting to whoever is free", async () => {
    const s = await page("two");
    const at = (await s.slots())[0];
    answer = cal([at, 60]);
    await addCalendar(s.actor, URL1);
    expect(await s.slots()).toContain(at);
    await book(s.slug, at);
    const [b] = await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, s.actor.organizationId));
    expect(b.hostId).toBe(s.other!.userId);
    expect((await connectedHosts(s.actor))).toEqual([s.actor.userId]);
  });

  it("looks again right before a time is taken, but not for every visitor", async () => {
    const s = await page();
    const [first, second, third] = await s.slots();
    answer = cal();
    await addCalendar(s.actor, URL1);
    await s.slots();
    expect(asked).toHaveLength(1);
    await age(s.actor.userId!, 2 * 60_000);
    answer = cal([first, 60]);
    expect(await s.slots()).toContain(first);
    expect(asked).toHaveLength(1);
    await expect(book(s.slug, first)).rejects.toThrow();
    expect(asked).toHaveLength(2);
    const { token } = await book(s.slug, second);
    await age(s.actor.userId!, 2 * 60_000);
    answer = cal([first, 60], [third, 60]);
    await expect(guestMove(token, third)).rejects.toThrow();
    await age(s.actor.userId!, 10 * 60_000);
    await Promise.all([s.slots(), s.slots(), moveSlots(token, ...s.range)]);
    expect(asked).toHaveLength(4);
  });

  it("keeps the last known times when the calendar goes quiet, and says so once", async () => {
    const s = await page();
    const at = (await s.slots())[0];
    answer = cal([at, 60]);
    await addCalendar(s.actor, URL1);
    answer = { ok: false, why: "There's no calendar at that address any more." };
    const mine = eq(calendarLinks.userId, s.actor.userId!);
    const told = () => systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.actor.organizationId), eq(notifications.title, "Squall can't read your calendar")));
    const later = (h: number) => refreshCalendars({ olderThan: 0, userIds: [s.actor.userId!] }, new Date(Date.now() + h * 3600_000));
    await later(1);
    expect((await systemDb().select().from(calendarLinks).where(mine))[0]).toMatchObject({ error: "There's no calendar at that address any more." });
    expect(await s.slots()).not.toContain(at);
    expect(await told()).toHaveLength(0);
    await later(7);
    await later(8);
    expect(await told()).toHaveLength(1);
    // Half a file would make busy times look free.
    answer = { ok: true, text: "BEGIN:VCALENDAR\r\nBEGIN:VEVENT" };
    await later(9);
    expect(await s.slots()).not.toContain(at);
    answer = cal();
    await later(10);
    expect((await systemDb().select().from(calendarLinks).where(mine))[0]).toMatchObject({ error: null, toldAt: null, busy: [] });
  });

  it("is each person's own, only for the agency, and only while they work there", async () => {
    const s = await page("two");
    answer = cal();
    const { id } = await addCalendar(s.actor, URL1);
    expect(await myCalendars(s.other!)).toEqual([]);
    expect((await removeCalendar(s.other!, { id })).ok).toBe(false);
    const stranger = await createAgency();
    expect((await removeCalendar(stranger.actor, { id })).ok).toBe(false);
    const { actor: shop } = await createOrgWithOwner();
    await expect(addCalendar(shop, URL1)).rejects.toThrow();
    await expect(myCalendars(shop)).rejects.toThrow();
    asked = [];
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.userId, s.actor.userId!), eq(memberships.organizationId, s.actor.organizationId)));
    await refreshCalendars({ olderThan: -1000, userIds: [s.actor.userId!] });
    await systemDb().update(memberships).set({ status: "active" }).where(eq(memberships.userId, s.actor.userId!));
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.actor.organizationId));
    await refreshCalendars({ olderThan: -1000, userIds: [s.actor.userId!] });
    expect(asked).toEqual([]);
    // Their private address doesn't stay behind when they leave.
    const left = () => systemDb().select({ id: calendarLinks.id }).from(calendarLinks).where(eq(calendarLinks.id, id));
    expect(await left()).toHaveLength(1);
    await systemDb().update(memberships).set({ status: "deactivated" }).where(eq(memberships.userId, s.actor.userId!));
    await refreshCalendars({ olderThan: DAY });
    expect(await left()).toHaveLength(0);
  });

  it("says what's wrong with an address before keeping it", async () => {
    const { actor } = await createAgency();
    const why = (u: string) => addCalendar(actor, u).then(() => null, (e) => e.fieldErrors?.url?.[0] ?? e.message);
    for (const u of ["", "my calendar", "ftp://x.test/a.ics", "https://127.0.0.1/a.ics", "https://user:pw@x.test/a.ics", "https://x.test:8080/a.ics", "javascript:alert(1)"]) expect(await why(u), u).toMatch(/whole address/);
    expect(asked).toEqual([]);
    answer = { ok: true, text: "<!doctype html>" };
    expect(await why("https://calendar.google.com/calendar/u/0/r")).toMatch(/not a calendar/);
    answer = cal();
    await addCalendar(actor, "webcal://p1-caldav.icloud.com/published/2/abc");
    expect(asked.at(-1)).toBe("https://p1-caldav.icloud.com/published/2/abc");
    expect(await why("https://p1-caldav.icloud.com/published/2/abc")).toMatch(/already connected/);
    for (let i = 0; i < 4; i++) await addCalendar(actor, `https://x.test/${i}.ics`);
    expect(await why("https://x.test/9.ics")).toMatch(/up to 5/);
  });

  it("one calendar that can't be opened doesn't hold up the others", async () => {
    const s = await page("two");
    answer = cal();
    await addCalendar(s.actor, URL1);
    await addCalendar(s.other!, URL1);
    await systemDb().update(calendarLinks).set({ url: "v1.broken" }).where(eq(calendarLinks.userId, s.actor.userId!));
    expect(await refreshCalendars({ olderThan: -1000, userIds: [s.actor.userId!, s.other!.userId!] })).toBe(1);
    expect((await myCalendars(s.actor))[0].error).toMatch(/Connect it again/);
  });

  it("never opens an address inside a network", async () => {
    const inside = { resolve: async () => [{ address: "10.0.0.5", family: 4 }], allowed: () => false };
    expect(await openCalendar("https://sneaky.example.com/a.ics", inside)).toEqual({ ok: false, why: "That address doesn't lead to a public calendar." });
    expect(calendarAddress("http://x.test/a.ics")).toBe("https://x.test/a.ics");
    expect(calendarAddress("https://[::1]/a.ics")).toBeNull();
  });
});
