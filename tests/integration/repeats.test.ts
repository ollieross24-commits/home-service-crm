import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { domainEvents as events, memberships, notifications, outboundActivity, outboundBookings as B, outboundMessages, tasks } from "@/server/db/schema";
import { addProspect, addProspectTask, blockTime, bookForProspect, changeMeetingByTeam, finishProspectTask, guestCancel, guestMove, meetingByToken, meetingIcs, moveSlots, prospectMeetings, saveBookingType, seriesPreview, stopProspectTask, teamSlots } from "@/server/domain/outbound";
import { teamNumbers } from "@/server/domain/outbound/reports";
import { createTask, setTaskDone, stopRepeating } from "@/server/domain/notes";
import { signId } from "@/server/security/signed";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string; text?: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
beforeEach(() => { process.env.RESEND_API_KEY = "re_test"; mail.sent.length = 0; });
afterEach(() => { delete process.env.RESEND_API_KEY; });

const DAY = 86400_000;
const ALL = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]])) as never;
type Agency = Awaited<ReturnType<typeof createAgency>>;
const type = (a: Agency, o: Record<string, unknown> = {}) => saveBookingType.orThrow(a.actor, { name: "Weekly call", minutes: 30, how: "phone", hostIds: [a.owner.id], hours: ALL, noticeHours: 0, horizonDays: 14, reminders: [{ minutes: 1440, channel: "email" }], ...o } as never);
let line = 1000;
const client = async (a: Agency, company = "Repeat Roofing") => (await addProspect.orThrow(a.actor, { company, contactName: "Rita Repeat", email: `rita${Math.random().toString(36).slice(2)}@x.test`, phone: `902-555-${String(++line).padStart(4, "0")}` } as never)).id;
/** 10 AM in Halifax, some days from now. Clocks change in between or not, it's always 10 AM. */
const ten = async (a: Agency, typeId: string, days: number) => {
  const from = new Date(Date.now() + days * DAY);
  const all = await teamSlots(a.actor, typeId, from.toISOString(), new Date(from.getTime() + 2 * DAY).toISOString());
  return all.find((s) => new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "America/Halifax" }).format(new Date(s)) === "10:00 AM")!;
};
const rows = (a: Agency, prospectId: string) => systemDb().select().from(B).where(and(eq(B.organizationId, a.organizationId), eq(B.prospectId, prospectId), isNull(B.withId))).orderBy(asc(B.startsAt));
const weeks = (from: Date, n: number) => new Date(from.getTime() + n * 7 * DAY);
const near = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) <= 3600_000;
const eventsOf = async (a: Agency, t: string) => (await systemDb().select({ n: sql<number>`count(*)::int` }).from(events).where(and(eq(events.organizationId, a.organizationId), eq(events.type, t))))[0].n;
const book = async (a: Agency, times = 5, every: "week" | "month" = "week", o: Record<string, unknown> = {}) => {
  const t = await type(a, o);
  const prospectId = await client(a);
  const at = await ten(a, t.id, 3);
  const r = await bookForProspect(a.actor, { prospectId, typeId: t.id, at, repeat: { every, times } });
  return { t, prospectId, at, r };
};

describe("a meeting that repeats", () => {
  it("books every date that's free, says which aren't, and tells the client once", async () => {
    const a = await createAgency();
    const t = await type(a);
    const prospectId = await client(a);
    const at = await ten(a, t.id, 3);
    const third = weeks(new Date(at), 2);
    await blockTime.orThrow(a.actor, { title: "Away", startsAt: new Date(third.getTime() - 2 * 3600_000).toISOString(), endsAt: new Date(third.getTime() + 3 * 3600_000).toISOString() });
    const seen = await seriesPreview(a.actor, { prospectId, typeId: t.id, at, every: "week", times: 5 });
    expect(seen.map((d) => d.free)).toEqual([true, true, false, true, true]);
    const r = await bookForProspect(a.actor, { prospectId, typeId: t.id, at, repeat: { every: "week", times: 5 } });
    expect(r.count).toBe(4);
    expect(r.skipped).toHaveLength(1);
    expect(near(r.skipped[0], third)).toBe(true);
    const all = await rows(a, prospectId);
    expect(all.map((b) => [b.seriesId, b.repeats, b.hostId])).toEqual(Array(4).fill([r.id, "week", a.owner.id]));
    expect(new Set(all.map((b) => new Intl.DateTimeFormat("en", { hour: "numeric", timeZone: "America/Halifax" }).format(b.startsAt)))).toEqual(new Set(["10 AM"]));
    // One email with every date, a reminder for each, and workflows start once.
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].subject).toMatch(/^Booked: Weekly call, from /);
    expect(mail.sent[0].text).toMatch(/every week/);
    expect(mail.sent[0].text!.match(/10:00 AM/g)!.length).toBeGreaterThanOrEqual(4);
    const waiting = await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.prospectId, prospectId), eq(outboundMessages.status, "scheduled")));
    expect(new Set(waiting.map((m) => m.bookingId)).size).toBe(4);
    expect(await eventsOf(a, "outbound.booked")).toBe(1);
    expect(await systemDb().select().from(outboundActivity).where(and(eq(outboundActivity.prospectId, prospectId), eq(outboundActivity.kind, "booking")))).toHaveLength(1);
    // Listed once, and counted as one meeting booked.
    const listed = await withSystemTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) => prospectMeetings(tx, a.organizationId, prospectId));
    expect(listed.map((m) => [m.id, m.after])).toEqual([[r.id, 3]]);
    const team = await withSystemTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) => teamNumbers(tx, { org: a.organizationId, tz: "America/Halifax", from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) }));
    expect(team.find((x) => x.id === a.owner.id)?.meetings).toBe(1);
  });

  it("refuses too many, a group page, another business and a first time that's gone", async () => {
    const a = await createAgency();
    const b = await createAgency("Other Agency");
    const t = await type(a);
    const prospectId = await client(a);
    const at = await ten(a, t.id, 3);
    const go = (o: Record<string, unknown>, who = a) => bookForProspect(who.actor, { prospectId, typeId: t.id, at, ...o } as never);
    await expect(go({ repeat: { every: "week", times: 27 } })).rejects.toThrow();
    await expect(go({ repeat: { every: "month", times: 13 } })).rejects.toThrow();
    await expect(go({ repeat: { every: "week", times: 1 } })).rejects.toThrow();
    await expect(go({ repeat: { every: "week", times: 3 } }, b)).rejects.toThrow(/not found/i);
    await expect(seriesPreview(b.actor, { prospectId, typeId: t.id, at, every: "week", times: 3 })).rejects.toThrow(/not found/i);
    const g = await type(a, { name: "Group", seats: 5, how: "video", place: "https://meet.test/x" });
    await expect(bookForProspect(a.actor, { prospectId, typeId: g.id, at, repeat: { every: "week", times: 3 } })).rejects.toThrow(/can't repeat/);
    await bookForProspect(a.actor, { prospectId: await client(a, "First In"), typeId: t.id, at });
    await expect(go({ repeat: { every: "week", times: 3 } })).rejects.toThrow();
    expect(await rows(a, prospectId)).toHaveLength(0);
  });

  it("gives every date to the same person, the one who's free most often", async () => {
    const a = await createAgency();
    const { actor: two } = await addMember(a.actor, "admin", "Sam Second");
    const t = await type(a, { hostIds: [a.owner.id, two.userId!] });
    const at = await ten(a, t.id, 3);
    const second = weeks(new Date(at), 1);
    await blockTime.orThrow(a.actor, { startsAt: new Date(second.getTime() - 2 * 3600_000).toISOString(), endsAt: new Date(second.getTime() + 3 * 3600_000).toISOString() });
    // Nobody owns this one yet, so it goes to whoever can make all of them.
    const prospectId = await client(a);
    await systemDb().execute(sql`update outbound_prospects set owner_id = null where id = ${prospectId}`);
    const r = await bookForProspect(a.actor, { prospectId, typeId: t.id, at, repeat: { every: "week", times: 3 } });
    expect(r.count).toBe(3);
    expect(new Set((await rows(a, prospectId)).map((b) => b.hostId))).toEqual(new Set([two.userId]));
  });

  it("works for somebody who only sees their own prospects, around everybody else's meetings", async () => {
    const a = await createAgency();
    const rep = await addMember(a.actor, "sales", "Rae Rep");
    const me = { ...rep.actor, ownProspectsOnly: true };
    const t = await type(a);
    const at = await ten(a, t.id, 3);
    // The owner's own client has the second week. The rep can't see who, only that it isn't free.
    const hidden = await client(a, "Not Yours");
    await systemDb().execute(sql`update outbound_prospects set owner_id = ${a.owner.id} where id = ${hidden}`);
    const theirs = await bookForProspect(a.actor, { prospectId: hidden, typeId: t.id, at: weeks(new Date(at), 1).toISOString() });
    const prospectId = await client(a, "Rae's Own");
    await systemDb().execute(sql`update outbound_prospects set owner_id = ${rep.actor.userId} where id = ${prospectId}`);
    const go = { prospectId, typeId: t.id, at };
    expect((await seriesPreview(me, { ...go, every: "week", times: 3 })).map((d) => d.free)).toEqual([true, false, true]);
    expect((await bookForProspect(me, { ...go, repeat: { every: "week", times: 3 } })).count).toBe(2);
    await expect(seriesPreview(me, { ...go, prospectId: hidden, every: "week", times: 3 })).rejects.toThrow(/not found/i);
    await expect(bookForProspect(me, { ...go, prospectId: hidden, repeat: { every: "week", times: 3 } })).rejects.toThrow(/not found/i);
    for (const rest of [true, false]) {
      await expect(changeMeetingByTeam(me, { id: theirs.id, cancel: "", rest })).rejects.toThrow(/not found/i);
      await expect(teamSlots(me, t.id, at, new Date(Date.parse(at) + DAY).toISOString(), { id: theirs.id, rest })).rejects.toThrow(/not found/i);
    }
    const task = await addProspectTask.orThrow(a.actor, { prospectId: hidden, title: "Secret", dueAt: at, assigneeId: "", repeat: "week" });
    expect((await stopProspectTask(me, { id: task.id })).ok).toBe(false);
    expect((await finishProspectTask(me, { id: task.id, done: true })).ok).toBe(false);
  });

  it("seats everybody each time when they host together", async () => {
    const a = await createAgency();
    const { actor: two } = await addMember(a.actor, "admin", "Sam Second");
    const { prospectId, r } = await book(a, 3, "week", { hostIds: [a.owner.id, two.userId!], together: true });
    const all = await rows(a, prospectId);
    const others = await systemDb().select().from(B).where(and(eq(B.organizationId, a.organizationId), sql`${B.withId} is not null`));
    expect(others.map((o) => o.withId).sort()).toEqual(all.map((b) => b.id).sort());
    const to = weeks(new Date(all[0].startsAt.getTime() + 3600_000), 0);
    expect(await changeMeetingByTeam(a.actor, { id: r.id, moveTo: to.toISOString(), rest: true })).toMatchObject({ changed: 3, stayed: [] });
    const seated = await systemDb().select().from(B).where(and(eq(B.organizationId, a.organizationId), sql`${B.withId} is not null`)).orderBy(asc(B.startsAt));
    expect(seated.map((x) => x.startsAt)).toEqual((await rows(a, prospectId)).map((x) => x.startsAt));
  });

  it("lets the client cancel one, or one and the rest", async () => {
    const a = await createAgency();
    const { prospectId } = await book(a, 5);
    const other = await client(a, "Somebody Else");
    await bookForProspect(a.actor, { prospectId: other, typeId: (await rows(a, prospectId))[0].typeId!, at: new Date((await rows(a, prospectId))[4].startsAt.getTime() + 2 * 3600_000 - 21 * DAY).toISOString() });
    const all = await rows(a, prospectId);
    mail.sent.length = 0;
    await guestCancel(signId("meeting", all[1].id), "");
    expect((await rows(a, prospectId)).map((b) => b.status)).toEqual(["booked", "canceled", "booked", "booked", "booked"]);
    const page = (await meetingByToken(signId("meeting", all[0].id)))!;
    expect(page.next.map((x) => x.id)).toEqual([all[2].id, all[3].id, all[4].id]);
    expect(page.repeats).toBe("Every week");
    expect((await meetingIcs(signId("meeting", all[0].id)))!.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    mail.sent.length = 0;
    const before = await eventsOf(a, "outbound.booking_canceled");
    await guestCancel(signId("meeting", all[2].id), "Closing for the winter", true);
    expect((await rows(a, prospectId)).map((b) => b.status)).toEqual(["booked", "canceled", "canceled", "canceled", "canceled"]);
    // One to the client. The host gets a note of their own.
    const theirs = mail.sent.filter((m) => m.to.includes("rita"));
    expect(theirs).toHaveLength(1);
    expect(theirs[0].text).toMatch(/These 3 meetings are canceled/);
    expect(await eventsOf(a, "outbound.booking_canceled")).toBe(before + 1);
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), sql`${notifications.title} like '%canceled%'`));
    expect(told).toHaveLength(2);
    expect(told.some((n) => n.body?.includes("and 2 after that"))).toBe(true);
    // Reminders go with them, and the other client's meeting stays.
    const waiting = await systemDb().select({ id: outboundMessages.bookingId }).from(outboundMessages).where(and(eq(outboundMessages.prospectId, prospectId), eq(outboundMessages.status, "scheduled")));
    expect(waiting.map((w) => w.id)).toEqual([all[0].id]);
    expect((await rows(a, other))[0].status).toBe("booked");
    await expect(guestCancel(signId("meeting", all[2].id), "", true)).rejects.toThrow(/already canceled/);
  });

  it("moves the rest along, even into each other's places, and leaves the ones that can't", async () => {
    const a = await createAgency();
    const b = await createAgency("Other Agency");
    const { prospectId, t } = await book(a, 4);
    const all = await rows(a, prospectId);
    mail.sent.length = 0;
    await expect(changeMeetingByTeam(b.actor, { id: all[0].id, moveTo: all[1].startsAt.toISOString(), rest: true })).rejects.toThrow(/not found/i);
    // By itself, the next one is in the way. With the rest, everybody steps up a week.
    await expect(changeMeetingByTeam(a.actor, { id: all[0].id, moveTo: all[1].startsAt.toISOString() })).rejects.toThrow();
    expect(await changeMeetingByTeam(a.actor, { id: all[0].id, moveTo: all[1].startsAt.toISOString(), rest: true })).toEqual({ changed: 4, stayed: [] });
    let now = await rows(a, prospectId);
    expect(now.map((x) => x.id)).toEqual(all.map((x) => x.id));
    now.forEach((x, i) => expect(near(x.startsAt, weeks(all[i].startsAt, 1))).toBe(true));
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].subject).toMatch(/^Moved: Weekly call, from /);
    // And back again, with something in the way of the third.
    const third = all[2].startsAt;
    const was = now[2].startsAt;
    const other = await client(a, "In The Way");
    await bookForProspect(a.actor, { prospectId: other, typeId: t.id, at: new Date(all[0].startsAt.getTime() + 2 * 3600_000).toISOString() });
    await systemDb().update(B).set({ startsAt: new Date(third.getTime() + 3600_000), endsAt: new Date(third.getTime() + 5400_000) }).where(eq(B.prospectId, other));
    const hourLater = new Date(now[0].startsAt.getTime() - 7 * DAY + 3600_000);
    const free = await teamSlots(a.actor, t.id, new Date(hourLater.getTime() - 3600_000).toISOString(), new Date(hourLater.getTime() + 7200_000).toISOString(), { id: now[0].id, rest: true });
    const to = free.find((s) => near(new Date(s), hourLater) && new Date(s) > all[0].startsAt && new Date(s).getTime() - all[0].startsAt.getTime() >= 3600_000)!;
    const r = await changeMeetingByTeam(a.actor, { id: now[0].id, moveTo: to, rest: true });
    expect(r.changed).toBe(3);
    expect(r.stayed).toEqual([was]);
    now = await rows(a, prospectId);
    expect(now.find((x) => x.id === all[2].id)!.startsAt).toEqual(was);
    // Every meeting still ahead has exactly one set of reminders.
    const waiting = await systemDb().select({ id: outboundMessages.bookingId }).from(outboundMessages).where(and(eq(outboundMessages.prospectId, prospectId), eq(outboundMessages.status, "scheduled")));
    expect(new Set(waiting.map((w) => w.id)).size).toBe(waiting.length);
  });

  it("lets the client move a far one around its own date, but not anywhere", async () => {
    const a = await createAgency();
    const { prospectId } = await book(a, 8);
    const last = (await rows(a, prospectId))[7];
    const token = signId("meeting", last.id);
    const near2 = await moveSlots(token, new Date(last.startsAt.getTime() - DAY).toISOString(), new Date(last.startsAt.getTime() + 2 * DAY).toISOString());
    expect(near2.length).toBeGreaterThan(5);
    const far = await moveSlots(token, new Date(last.startsAt.getTime() + 20 * DAY).toISOString(), new Date(last.startsAt.getTime() + 25 * DAY).toISOString());
    expect(far).toHaveLength(0);
    await expect(guestMove(token, new Date(last.startsAt.getTime() + 28 * DAY).toISOString())).rejects.toThrow();
    await guestMove(token, near2.at(-1)!);
    expect((await rows(a, prospectId))[7].startsAt.toISOString()).toBe(near2.at(-1));
    // One by itself keeps to what the page offers.
    const one = await client(a, "Just Once");
    const type1 = last.typeId!;
    const soon = (await teamSlots(a.actor, type1, new Date(Date.now() + 5 * DAY).toISOString(), new Date(Date.now() + 6 * DAY).toISOString())).at(-1)!;
    const single = await bookForProspect(a.actor, { prospectId: one, typeId: type1, at: soon });
    expect(await moveSlots(signId("meeting", single.id), new Date(Date.now() + 15 * DAY).toISOString(), new Date(Date.now() + 19 * DAY).toISOString())).toHaveLength(0);
    // Everybody else is where they were.
    expect((await rows(a, prospectId)).filter((x) => x.moved)).toHaveLength(1);
  });
});

describe("to-dos that repeat", () => {
  const open = (org: string) => systemDb().select().from(tasks).where(and(eq(tasks.organizationId, org), isNull(tasks.completedAt), isNull(tasks.deletedAt)));

  it("make the next one when they're checked off, once, and take it back", async () => {
    const o = await createOrgWithOwner();
    const due = new Date(Date.now() + DAY);
    await expect(createTask.orThrow(o.actor, { title: "Send the report", repeat: "month" })).rejects.toThrow(/due first/);
    const t = (await createTask.orThrow(o.actor, { title: "Send the report", dueAt: due.toISOString(), repeat: "week" }))!;
    await setTaskDone.orThrow(o.actor, { id: t.id, done: true });
    await setTaskDone.orThrow(o.actor, { id: t.id, done: true });
    let left = await open(o.organizationId);
    expect(left.map((x) => [x.title, x.assigneeId, x.repeat?.every])).toEqual([["Send the report", o.actor.userId, "week"]]);
    expect(near(left[0].dueAt!, new Date(due.getTime() + 7 * DAY))).toBe(true);
    await setTaskDone.orThrow(o.actor, { id: t.id, done: false });
    left = await open(o.organizationId);
    expect(left.map((x) => x.id)).toEqual([t.id]);
    await setTaskDone.orThrow(o.actor, { id: t.id, done: true });
    [left] = [await open(o.organizationId)];
    expect(left).toHaveLength(1);
    // The next one is done too, so putting the first back leaves it alone.
    await stopRepeating.orThrow(o.actor, { id: left[0].id });
    await setTaskDone.orThrow(o.actor, { id: left[0].id, done: true });
    expect(await open(o.organizationId)).toHaveLength(0);
    await setTaskDone.orThrow(o.actor, { id: t.id, done: false });
    await setTaskDone.orThrow(o.actor, { id: t.id, done: true });
    expect(await open(o.organizationId)).toHaveLength(0);
  });

  it("stay with who may change them, and leave with who left", async () => {
    const o = await createOrgWithOwner();
    const other = await createOrgWithOwner();
    const { actor: crew } = await addMember(o.actor, "technician", "Tim Tech");
    const { actor: gone } = await addMember(o.actor, "technician", "Gone Gary");
    const t = (await createTask.orThrow(o.actor, { title: "Check the van", dueAt: new Date(Date.now() + DAY).toISOString(), assigneeId: gone.userId, repeat: "day" }))!;
    for (const x of [crew, other.actor]) {
      expect((await stopRepeating(x, { id: t.id })).ok).toBe(false);
      expect((await setTaskDone(x, { id: t.id, done: true })).ok).toBe(false);
    }
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.organizationId, o.organizationId), eq(memberships.userId, gone.userId!)));
    await setTaskDone.orThrow(o.actor, { id: t.id, done: true });
    expect((await open(o.organizationId)).map((x) => x.assigneeId)).toEqual([o.actor.userId]);
  });

  it("work for prospects, and only the agency's own", async () => {
    const a = await createAgency();
    const b = await createAgency("Other Agency");
    const prospectId = await client(a);
    const { id } = await addProspectTask.orThrow(a.actor, { prospectId, title: "Monthly check-in", dueAt: new Date(Date.now() - 40 * DAY).toISOString(), assigneeId: "", repeat: "month" });
    expect((await finishProspectTask(b.actor, { id, done: true })).ok).toBe(false);
    expect((await stopProspectTask(b.actor, { id })).ok).toBe(false);
    await finishProspectTask.orThrow(a.actor, { id, done: true });
    const [next] = await open(a.organizationId);
    expect(next).toMatchObject({ entityType: "outbound_prospect", entityId: prospectId, title: "Monthly check-in" });
    expect(next.dueAt!.getTime()).toBeGreaterThan(Date.now());
    await stopProspectTask.orThrow(a.actor, { id: next.id });
    await finishProspectTask.orThrow(a.actor, { id: next.id, done: true });
    expect(await open(a.organizationId)).toHaveLength(0);
    // A to-do that isn't for a prospect isn't changed from here.
    const own = (await createTask.orThrow(a.actor, { title: "Mine", dueAt: new Date().toISOString(), repeat: "day" }))!;
    expect((await stopProspectTask(a.actor, { id: own.id })).ok).toBe(false);
  });
});
