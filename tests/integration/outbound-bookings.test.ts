import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { notifications, outboundBookings, outboundBookingTypes, outboundDeals, outboundMessages, outboundProspects } from "@/server/db/schema";
import { addProspect, blockTime, bookForProspect, bookPublic, cancelGroup, finishGroup, finishMeeting, guestCancel, guestMove, listBookings, meetingByToken, meetingIcs, meetingsForFeed, moveSlots, publicBookingPage, publicPlaces, publicSlots, saveBookingType, unblockTime } from "@/server/domain/outbound";
import { intakeProspect, plainName } from "@/server/domain/outbound/intake";
import { visitorCtx } from "@/server/domain/outbound/gate";
import { calendarFeedFor, rotateCalendarFeed } from "@/server/domain/calendar/feed";
import { withSystemTenant } from "@/server/db/client";
import { signId } from "@/server/security/signed";
import { OFFICE_HOURS, dayKey, isFree, openStarts, type SlotRules } from "@/lib/booking-slots";
import { prospectVars } from "@/lib/outbound-messages";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string; text?: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
beforeEach(() => { process.env.RESEND_API_KEY = "re_test"; mail.sent.length = 0; });
afterEach(() => { delete process.env.RESEND_API_KEY; });

const rules = (o: Partial<SlotRules> = {}): SlotRules => ({ minutes: 60, stepMinutes: 60, bufferMinutes: 0, noticeHours: 0, horizonDays: 30, dailyMax: null, hours: { mon: [["09:00", "12:00"]] }, timezone: "America/Toronto", ...o });
const ALL: typeof OFFICE_HOURS = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]]));

describe("which times are offered", () => {
  it("keeps local hours, the notice and the far end", () => {
    const now = new Date("2026-12-27T12:00:00Z"); // Sunday
    const all = openStarts(rules(), now, new Date("2027-01-10T00:00:00Z"), now).map((d) => d.toISOString());
    expect(all).toEqual(["2026-12-28T14:00:00.000Z", "2026-12-28T15:00:00.000Z", "2026-12-28T16:00:00.000Z", "2027-01-04T14:00:00.000Z", "2027-01-04T15:00:00.000Z", "2027-01-04T16:00:00.000Z"]);
    expect(openStarts(rules({ noticeHours: 27 }), now, new Date("2026-12-30T00:00:00Z"), now)).toHaveLength(2);
    expect(openStarts(rules({ horizonDays: 3 }), now, new Date("2027-01-10T00:00:00Z"), now)).toHaveLength(3);
  });
  it("survives the clocks changing", () => {
    const now = new Date("2027-03-12T12:00:00Z");
    const spring = openStarts(rules({ hours: { sun: [["01:00", "05:00"]] } }), now, new Date("2027-03-15T00:00:00Z"), now).map((d) => d.toISOString());
    // 2 AM doesn't exist that night.
    expect(spring).toEqual(["2027-03-14T06:00:00.000Z", "2027-03-14T07:00:00.000Z", "2027-03-14T08:00:00.000Z"]);
  });
  it("keeps the breather on both sides", () => {
    const busy = [{ start: new Date("2026-12-28T15:00:00Z"), end: new Date("2026-12-28T16:00:00Z") }];
    expect(isFree(new Date("2026-12-28T16:00:00Z"), { minutes: 30, bufferMinutes: 0 }, busy)).toBe(true);
    expect(isFree(new Date("2026-12-28T16:00:00Z"), { minutes: 30, bufferMinutes: 15 }, busy)).toBe(false);
    expect(isFree(new Date("2026-12-28T14:30:00Z"), { minutes: 30, bufferMinutes: 15 }, busy)).toBe(false);
  });
});

const type = async (a: Awaited<ReturnType<typeof createAgency>>, o: Record<string, unknown> = {}) => saveBookingType.orThrow(a.actor, { name: "Intro call", minutes: 30, how: "phone", hostIds: [a.owner.id], hours: ALL, noticeHours: 1, reminders: [{ minutes: 1440, channel: "email" }, { minutes: 60, channel: "sms" }], ...o } as never);
const window = () => [new Date().toISOString(), new Date(Date.now() + 12 * 86400_000).toISOString()] as const;
const guest = (at: string, o: Record<string, unknown> = {}) => ({ at, timezone: "America/Vancouver", name: "Gail Guest", company: "Gail's Gutters", email: `gail${Math.random().toString(36).slice(2)}@x.test`, phone: "902-555-0177", textOk: true, ...o });

describe("booking", () => {
  it("books, tells them, moves the prospect along, and offers the time to nobody else", async () => {
    const a = await createAgency();
    const { slug } = await type(a, { questions: [{ id: "q1", label: "What do you sell?", required: true }] });
    const slots = await publicSlots(slug, ...window());
    const at = slots.at(-1)!;
    await expect(bookPublic(slug, guest(at))).rejects.toThrow(/What do you sell/);
    await expect(bookPublic(slug, guest(at, { phone: "", answers: { q1: "Gutters" } }))).rejects.toThrow(/number to call/);
    const g = guest(at, { answers: { q1: "Gutters" } });
    const { token } = await bookPublic(slug, g);
    const [p] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, a.organizationId));
    expect(p).toMatchObject({ company: "Gail's Gutters", email: g.email, stage: "meeting", consentBasis: "inquiry", ownerId: a.owner.id, timezone: "America/Vancouver" });
    expect(await systemDb().select().from(outboundDeals).where(eq(outboundDeals.prospectId, p.id))).toHaveLength(1);
    expect(mail.sent.find((m) => m.to === g.email)!.text).toMatch(/P[SD]T\)[\s\S]*call you at \(902\) 555-0177[\s\S]*\/b\/m\//);
    const waiting = await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.prospectId, p.id), eq(outboundMessages.status, "scheduled")));
    expect(waiting.map((w) => w.channel).sort()).toEqual(["email", "sms"]);
    expect(await publicSlots(slug, ...window())).not.toContain(at);
    await expect(bookPublic(slug, guest(at, { answers: { q1: "x" } }))).rejects.toThrow(/took that time/);
    expect(await meetingByToken(token)).toMatchObject({ title: "Intro call", status: "booked", canMove: true });
    expect(await meetingIcs(token)).toContain("SUMMARY:Intro call with");
    expect(await meetingByToken(`${token}x`)).toBeNull();
    expect((await meetingsForFeed(a.owner.id, a.organizationId, new Date(), new Date(Date.now() + 30 * 86400_000)))).toHaveLength(1);

    const to = (await moveSlots(token, ...window()))[0];
    await guestMove(token, to);
    expect((await meetingByToken(token))!.startsAt.toISOString()).toBe(to);
    expect(await publicSlots(slug, ...window())).toContain(at);
    await expect(guestMove(token, "2020-01-01T10:00:00Z")).rejects.toThrow();
    await guestCancel(token, "Changed my mind");
    expect((await meetingByToken(token))!.status).toBe("canceled");
    await expect(guestCancel(token, "")).rejects.toThrow(/already canceled/);
    expect(await systemDb().select().from(outboundMessages).where(and(eq(outboundMessages.prospectId, p.id), eq(outboundMessages.status, "scheduled")))).toHaveLength(0);
  });

  it("two people racing for one time: one gets it", async () => {
    const a = await createAgency();
    const { slug } = await type(a);
    const at = (await publicSlots(slug, ...window()))[3];
    const r = await Promise.allSettled([bookPublic(slug, guest(at)), bookPublic(slug, guest(at)), bookPublic(slug, guest(at))]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId))).toHaveLength(1);
  });

  it("shares meetings between people, and blocked time counts", async () => {
    const a = await createAgency();
    const rep = await addMember(a.actor, "sales", "Rep Two");
    const { slug } = await type(a, { hostIds: [a.owner.id, rep.actor.userId] });
    const slots = await publicSlots(slug, ...window());
    await bookPublic(slug, guest(slots[5], { email: "one@x.test", phone: "902-555-0101" }));
    await bookPublic(slug, guest(slots[9], { email: "two@x.test", phone: "902-555-0102" }));
    const rows = await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId));
    expect(new Set(rows.map((r) => r.hostId)).size).toBe(2);
    const { slug: solo } = await type(a, { name: "Solo" });
    const day = (await publicSlots(solo, ...window())).at(-1)!;
    await blockTime.orThrow(a.actor, { startsAt: day, endsAt: new Date(new Date(day).getTime() + 3600_000).toISOString(), title: "Dentist" });
    expect(await publicSlots(solo, ...window())).not.toContain(day);
    const block = (await listBookings(a.actor)).upcoming.find((b) => b.status === "blocked")!;
    await unblockTime.orThrow(a.actor, { id: block.id });
    expect(await publicSlots(solo, ...window())).toContain(day);
  });

  it("keeps to the most meetings a day", async () => {
    const a = await createAgency();
    const { slug } = await type(a, { dailyMax: 1 });
    const slots = await publicSlots(slug, ...window());
    const at = slots.at(-2)!;
    await bookPublic(slug, guest(at));
    const day = dayKey(new Date(at), a.actor.timezone);
    expect((await publicSlots(slug, ...window())).filter((s) => dayKey(new Date(s), a.actor.timezone) === day)).toEqual([]);
  });

  it("a link sent to a prospect books that prospect and never overwrites what's on record", async () => {
    const a = await createAgency();
    const { slug } = await type(a);
    const { id } = await addProspect.orThrow(a.actor, { company: "Real Name Ltd", contactName: "Rae Real", email: "rae@real.test", phone: "902-555-0155" } as never);
    const page = await publicBookingPage(slug, signId("book", id));
    expect(page?.known).toMatchObject({ name: "Rae Real", email: "rae@real.test" });
    expect((await publicBookingPage(slug, signId("meeting", id)))?.known).toBeNull();
    const at = (await publicSlots(slug, ...window()))[0];
    await bookPublic(slug, guest(at, { prospect: signId("book", id), name: "Somebody Else", company: "Other" }));
    const all = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, a.organizationId));
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ company: "Real Name Ltd", contactName: "Rae Real", email: "rae@real.test", stage: "meeting" });
  });

  it("the team can book, and mark who showed up", async () => {
    const a = await createAgency();
    const b = await createAgency("Other");
    const t = await type(a);
    const { id } = await addProspect.orThrow(a.actor, { company: "Team Booked", email: "tb@x.test", phone: "902-555-0166" } as never);
    const at = (await publicSlots(t.slug, ...window()))[0];
    await expect(bookForProspect(b.actor, { prospectId: id, typeId: t.id, at })).rejects.toThrow();
    const m = await bookForProspect(a.actor, { prospectId: id, typeId: t.id, at });
    expect((await finishMeeting(a.actor, { id: m.id, status: "no_show" })).ok).toBe(false);
    await systemDb().update(outboundBookings).set({ startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() - 1800_000) }).where(eq(outboundBookings.id, m.id));
    expect((await finishMeeting(b.actor, { id: m.id, status: "no_show" })).ok).toBe(false);
    await finishMeeting.orThrow(a.actor, { id: m.id, status: "no_show" });
    expect((await listBookings(a.actor)).past[0]).toMatchObject({ status: "no_show", company: "Team Booked" });
  });

  it("is closed to businesses that aren't the agency", async () => {
    const o = await createOrgWithOwner();
    expect((await saveBookingType(o.actor, { name: "x", minutes: 30, how: "phone", hostIds: [o.actor.userId!], hours: ALL })).ok).toBe(false);
    const a = await createAgency();
    expect((await saveBookingType(a.actor, { name: "x", minutes: 30, how: "phone", hostIds: [o.actor.userId!], hours: ALL })).ok).toBe(false);
    expect((await saveBookingType(a.actor, { name: "x", minutes: 30, how: "video", place: "javascript:alert(1)", hostIds: [a.owner.id], hours: ALL })).ok).toBe(false);
    expect((await saveBookingType(a.actor, { name: "x", minutes: 30, how: "phone", hostIds: [a.owner.id], hours: { mon: [["17:00", "09:00"]] } })).ok).toBe(false);
  });
});

describe("what visitors type", () => {
  it("can't put a web address or fill-ins in an email to someone else", () => {
    expect(plainName("Win now https://evil.test/x <b>{{my_phone}}</b>")).toBe("Win now bmy_phone/b");
    // Characters that are taken out can't be used to hide an address from the check, on their own or joined up.
    for (const hidden of ["ht[tps://evil.test/x", "https:\u200b//evil.test/x", "w{w}w.evil.test/x", "ht\u0000tps://evil.test/x", "hthttps://a.test tps://evil.test/x", "[Prize](ht<tps://evil.test/x)"]) expect(plainName(hidden)).not.toMatch(/https?:\/\/|www\./i);
    expect(plainName("roof\nleak\tnow")).toBe("roof leak now");
    expect(prospectVars({ contactName: "evil.com is great", company: "x", city: null, niche: null, custom: {} }, { name: null, company: "A", phone: null }).first_name).toBe("there");
    expect(prospectVars({ contactName: "J.P. Smith", company: "x", city: null, niche: null, custom: {} }, { name: null, company: "A", phone: null }).first_name).toBe("J.P.");
  });
  it("the same phone with another email is somebody new", async () => {
    const a = await createAgency();
    await addProspect.orThrow(a.actor, { company: "First", email: "first@x.test", phone: "902-555-0188" } as never);
    const r = await withSystemTenant({ organizationId: a.organizationId }, (tx) => intakeProspect(visitorCtx(tx, a.organizationId), { name: "New", email: "second@x.test", phone: "902-555-0188", source: "t", consentNote: "t" }));
    expect(r.isNew).toBe(true);
  });
});

describe("groups", () => {
  const group = (a: Awaited<ReturnType<typeof createAgency>>, o: Record<string, unknown> = {}) => type(a, { name: "Workshop", minutes: 60, stepMinutes: 60, how: "video", place: "https://meet.example.test/x", seats: 3, reminders: [], ...o });
  const rows = (org: string) => systemDb().select().from(outboundBookings).where(and(eq(outboundBookings.organizationId, org), eq(outboundBookings.status, "booked")));
  const left = async (slug: string, at: string) => (await publicPlaces(slug, ...window())).find((s) => s.at === at)?.left;

  it("fills up one meeting, counts the places down, then takes no more", async () => {
    const a = await createAgency();
    const { slug } = await group(a);
    const other = await type(a);
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    expect(await left(slug, at)).toBe(3);
    const first = await bookPublic(slug, guest(at));
    expect(await left(slug, at)).toBe(2);
    // Another kind of meeting can't land on top of it.
    expect(await publicSlots(other.slug, ...window())).not.toContain(at);
    await expect(bookPublic(other.slug, guest(at))).rejects.toThrow(/just took that time/);
    await bookPublic(slug, guest(at));
    await bookPublic(slug, guest(at));
    expect(await left(slug, at)).toBeUndefined();
    await expect(bookPublic(slug, guest(at))).rejects.toThrow(/just took that time/);
    const all = await rows(a.organizationId);
    expect(new Set(all.map((b) => `${b.slot}|${b.hostId}`)).size).toBe(1);
    // Somebody drops out, and their place opens up.
    await guestCancel(first.token, "");
    expect(await left(slug, at)).toBe(1);
    expect(JSON.stringify([await publicPlaces(slug, ...window()), await publicBookingPage(slug)])).not.toMatch(/Gail|902/);
  });

  it("ten people racing for three places: three get in", async () => {
    const a = await createAgency();
    const { slug } = await group(a);
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    const got = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => bookPublic(slug, guest(at, { phone: `902555${String(2000 + i)}` }))));
    expect(got.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await rows(a.organizationId)).toHaveLength(3);
  });

  it("fills one host's meeting before starting another, and counts a group as one a day", async () => {
    const a = await createAgency();
    const { actor: mate } = await addMember(a.actor, "sales", "Sam Rep");
    const { slug } = await group(a, { hostIds: [a.owner.id, mate.userId], seats: 2, dailyMax: 1 });
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    expect(await left(slug, at)).toBe(4);
    for (let i = 0; i < 4; i++) await bookPublic(slug, guest(at));
    const hosts = (await rows(a.organizationId)).map((b) => b.hostId);
    expect(new Set(hosts.slice(0, 2)).size).toBe(1);
    expect(new Set(hosts.slice(2)).size).toBe(1);
    expect(new Set(hosts).size).toBe(2);
    // Both have had their one meeting that day.
    const day = dayKey(new Date(at), "America/Halifax");
    expect((await publicSlots(slug, ...window())).filter((s) => dayKey(new Date(s), "America/Halifax") === day)).toEqual([]);
  });

  it("moving takes a place in the new group, and changing the length later doesn't break one that has people", async () => {
    const a = await createAgency();
    const { id, slug } = await group(a);
    const slots = await publicSlots(slug, ...window());
    // With an hour after it the same day, so 90 minutes still fit whatever time it is now.
    const i = slots.findLastIndex((s, n) => n >= 2 && slots[n + 1] && Date.parse(slots[n + 1]) - Date.parse(s) === 3600_000);
    const [to, from] = [slots[i], slots[i - 2]];
    const { token } = await bookPublic(slug, guest(from));
    await bookPublic(slug, guest(to));
    await group(a, { id, minutes: 90 });
    await guestMove(token, to);
    expect(await left(slug, to)).toBe(1);
    const all = await rows(a.organizationId);
    expect(new Set(all.map((b) => b.slot)).size).toBe(1);
    expect(new Set(all.map((b) => b.endsAt.getTime())).size).toBe(1);
    // Back to one at a time: the group that's there keeps its people and takes nobody else.
    await group(a, { id, seats: 1 });
    await expect(bookPublic(slug, guest(to))).rejects.toThrow(/just took that time/);
  });

  it("is called off for everybody at once, by this business only", async () => {
    const a = await createAgency();
    const { slug } = await group(a);
    const slots = await publicSlots(slug, ...window());
    const at = slots.at(-1)!;
    await bookPublic(slug, guest(at));
    await bookPublic(slug, guest(at));
    await bookPublic(slug, guest(slots.at(-3)!));
    const [one] = (await rows(a.organizationId)).filter((b) => b.startsAt.toISOString() === at);
    const b = await createAgency(`Other ${Math.random()}`);
    await expect(cancelGroup(b.actor, { id: one.id })).rejects.toThrow(/not found/i);
    mail.sent.length = 0;
    expect(await cancelGroup(a.actor, { id: one.id, reason: "The room flooded" })).toEqual({ people: 2 });
    expect(mail.sent.filter((m) => /^Canceled: Workshop/.test(m.subject) && m.html.includes("The room flooded"))).toHaveLength(2);
    expect(await rows(a.organizationId)).toHaveLength(1);
    expect(await left(slug, at)).toBe(3);
    await expect(cancelGroup(a.actor, { id: one.id })).rejects.toThrow(/already canceled/);
    const solo = await type(a);
    const alone = (await publicSlots(solo.slug, ...window()))[0];
    await bookPublic(solo.slug, guest(alone));
    const [x] = (await rows(a.organizationId)).filter((r) => r.typeId === solo.id);
    await expect(cancelGroup(a.actor, { id: x.id })).rejects.toThrow(/not found/i);
  });

  it("goes through while people in it are canceling and moving", async () => {
    const a = await createAgency();
    const { slug } = await group(a, { seats: 6 });
    const slots = await publicSlots(slug, ...window());
    const [at, to] = [slots.at(-1)!, slots.at(-4)!];
    const tokens: string[] = [];
    for (let i = 0; i < 6; i++) tokens.push((await bookPublic(slug, guest(at, { phone: `902555${3000 + i}` }))).token);
    const [one] = await rows(a.organizationId);
    const [all, ...rest] = await Promise.allSettled([cancelGroup(a.actor, { id: one.id }), ...tokens.map((t, i) => (i % 2 ? guestMove(t, to) : guestCancel(t, "")))]);
    expect(all.status).toBe("fulfilled");
    // Whoever came second hears why. Nobody is stuck in between.
    for (const r of rest) if (r.status === "rejected") expect(String(r.reason)).toMatch(/already canceled/);
    expect((await rows(a.organizationId)).filter((b) => b.startsAt.toISOString() === at)).toEqual([]);
  });

  it("can keep the time closed after calling it off", async () => {
    const a = await createAgency();
    const { slug } = await group(a);
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    await bookPublic(slug, guest(at));
    const [one] = await rows(a.organizationId);
    await cancelGroup(a.actor, { id: one.id, close: true });
    expect(await publicSlots(slug, ...window())).not.toContain(at);
    const { upcoming } = await listBookings(a.actor);
    expect(upcoming.map((b) => [b.status, b.title])).toEqual([["blocked", "Workshop, canceled"]]);
  });

  it("tells everybody the same place, even when the page changes in between", async () => {
    const a = await createAgency();
    const { id, slug } = await group(a);
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    await bookPublic(slug, guest(at));
    await group(a, { id, name: "New name", place: "https://meet.example.test/other" });
    await bookPublic(slug, guest(at));
    expect(new Set((await rows(a.organizationId)).map((b) => `${b.title} ${b.place}`))).toEqual(new Set(["Workshop https://meet.example.test/x"]));
  });

  it("the team can't put somebody in twice, and marks everybody left as shown up at once", async () => {
    const a = await createAgency();
    const { id, slug } = await group(a);
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    await bookPublic(slug, guest(at));
    await bookPublic(slug, guest(at));
    await bookPublic(slug, guest(at));
    const all = await rows(a.organizationId);
    await guestCancel(signId("meeting", all[2].id), "");
    await expect(bookForProspect(a.actor, { prospectId: all[0].prospectId!, typeId: id, at })).rejects.toThrow(/already have a place/);
    await expect(finishGroup.orThrow(a.actor, { id: all[0].id })).rejects.toThrow(/hasn't started/);
    await systemDb().update(outboundBookings).set({ startsAt: new Date(Date.now() - 7200_000), endsAt: new Date(Date.now() - 3600_000) }).where(eq(outboundBookings.organizationId, a.organizationId));
    const b = await createAgency(`Other ${Math.random()}`);
    await expect(finishGroup.orThrow(b.actor, { id: all[0].id })).rejects.toThrow(/not found/i);
    await finishMeeting.orThrow(a.actor, { id: all[0].id, status: "no_show" });
    expect(await finishGroup.orThrow(a.actor, { id: all[0].id })).toEqual({ people: 1 });
    const after = await systemDb().select({ id: outboundBookings.id, status: outboundBookings.status }).from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId));
    expect(Object.fromEntries(after.map((r) => [r.id, r.status]))).toEqual({ [all[0].id]: "no_show", [all[1].id]: "done", [all[2].id]: "canceled" });
  });

  it("is one entry on the host's own calendar, with who's coming inside", async () => {
    const a = await createAgency();
    const { slug } = await group(a);
    const at = (await publicSlots(slug, ...window())).at(-1)!;
    await bookPublic(slug, guest(at));
    await bookPublic(slug, guest(at));
    const url = (await rotateCalendarFeed.orThrow(a.actor, {})).url;
    const ics = (await calendarFeedFor(url.split("/api/calendar/")[1].replace(/\.ics$/, "")))!;
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("SUMMARY:Workshop: 2 people");
  });

  it("needs somewhere to meet, and a sensible size", async () => {
    const a = await createAgency();
    await expect(group(a, { how: "phone" })).rejects.toThrow(/video or in person/);
    for (const seats of [0, 101, 2.5]) await expect(group(a, { seats })).rejects.toThrow();
  });
});

describe("everybody in one meeting", () => {
  const seats = (id: string) => systemDb().select().from(outboundBookings).where(eq(outboundBookings.withId, id));
  const main = async (org: string) => (await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, org))).filter((b) => !b.withId);
  const three = async () => {
    const a = await createAgency();
    const moe = await addMember(a.actor, "sales", "Moe Rep");
    const ann = await addMember(a.actor, "sales", "Ann Rep");
    const ids = [a.owner.id, moe.actor.userId!, ann.actor.userId!];
    return { a, moe, ann, ids, t: await type(a, { name: "Pitch", hostIds: ids, together: true }) };
  };

  it("offers a time only when all of them are free, and takes it for all of them", async () => {
    const { a, moe, ann, ids, t } = await three();
    const slots = await publicSlots(t.slug, ...window());
    const [busy, at] = [slots.at(-1)!, slots.at(-5)!];
    await blockTime.orThrow(moe.actor, { startsAt: busy, endsAt: new Date(new Date(busy).getTime() + 1800_000).toISOString() });
    expect(await publicSlots(t.slug, ...window())).not.toContain(busy);
    await expect(bookPublic(t.slug, guest(busy))).rejects.toThrow(/took that time/);

    const g = guest(at);
    const { token } = await bookPublic(t.slug, g);
    const [b] = await main(a.organizationId).then((all) => all.filter((x) => x.prospectId));
    expect((await seats(b.id)).map((s) => s.status)).toEqual(["blocked", "blocked"]);
    // Each of them is taken on their own pages too.
    for (const id of ids) expect(await publicSlots((await type(a, { name: `Solo ${id}`, hostIds: [id] })).slug, ...window())).not.toContain(at);
    // The guest hears every name, and all of them hear about the guest.
    const lead = ids.indexOf(b.hostId!) === 0 ? a.owner.name : b.hostId === ids[1] ? "Moe Rep" : "Ann Rep";
    const host = (await meetingByToken(token))!.host!;
    expect(host.startsWith(lead)).toBe(true);
    for (const n of [a.owner.name, "Moe Rep", "Ann Rep"]) expect(host).toContain(n);
    expect(mail.sent.find((m) => m.to === g.email)!.text).toContain(host);
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), eq(notifications.type, "outbound.booked")));
    expect(new Set(told.map((n) => n.userId))).toEqual(new Set(ids));
    // One meeting on the list and in the reports, with everybody's name, and in each calendar.
    const up = (await listBookings(a.actor)).upcoming.filter((x) => x.typeId);
    expect(up).toHaveLength(1);
    expect(up[0].others).toHaveLength(2);
    for (const id of ids) expect(await meetingsForFeed(id, a.organizationId, new Date(), new Date(Date.now() + 30 * 86400_000))).toHaveLength(1);
    expect(ann.actor.organizationId).toBe(a.organizationId);
  });

  it("can't be opened up for one of them by hand, moves and cancels as one", async () => {
    const { a, moe, t } = await three();
    const slots = await publicSlots(t.slug, ...window());
    const { token } = await bookPublic(t.slug, guest(slots[4]));
    const [b] = await main(a.organizationId);
    const [s] = await seats(b.id);
    await unblockTime.orThrow(a.actor, { id: s.id });
    expect(await seats(b.id)).toHaveLength(2);
    await expect(guestCancel(signId("meeting", s.id), "")).rejects.toThrow();

    // Half an hour later overlaps nothing but itself.
    expect(await moveSlots(token, ...window())).toContain(slots[4]);
    await guestMove(token, slots[5]);
    expect((await seats(b.id)).map((x) => x.startsAt.toISOString())).toEqual([slots[5], slots[5]]);
    expect(await publicSlots(t.slug, ...window())).toContain(slots[4]);
    // One of them gets busy at the time they want.
    await blockTime.orThrow(moe.actor, { startsAt: slots[8], endsAt: new Date(new Date(slots[8]).getTime() + 1800_000).toISOString() });
    await expect(guestMove(token, slots[8])).rejects.toThrow(/took that time/);
    expect((await seats(b.id)).map((x) => x.startsAt.toISOString())).toEqual([slots[5], slots[5]]);
    // The page now has two people, so the next move lets the third go.
    await systemDb().update(outboundBookingTypes).set({ hostIds: [a.owner.id, moe.actor.userId!] }).where(eq(outboundBookingTypes.id, t.id));
    await guestMove(token, slots[6]);
    expect(await seats(b.id)).toHaveLength(1);
    await guestCancel(token, "");
    expect((await seats(b.id)).map((x) => x.status)).toEqual(["lapsed"]);
    expect(await publicSlots(t.slug, ...window())).toContain(slots[6]);
  });

  it("loses the race when one of them is taken on another page at the same moment", async () => {
    const { a, moe, t } = await three();
    const solo = await type(a, { name: "Moe only", hostIds: [moe.actor.userId!] });
    const at = (await publicSlots(t.slug, ...window()))[7];
    const r = await Promise.allSettled([bookPublic(t.slug, guest(at)), bookPublic(solo.slug, guest(at)), bookPublic(t.slug, guest(at))]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of r) if (x.status === "rejected") expect(String(x.reason.message)).toMatch(/took that time/);
    expect((await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId))).filter((b) => b.hostId === moe.actor.userId)).toHaveLength(1);
  });

  it("never gets stuck when two pages want the same people at once", async () => {
    const { a, ids, t } = await three();
    const other = await type(a, { name: "Review", hostIds: [...ids].reverse(), together: true });
    for (const at of (await publicSlots(t.slug, ...window())).filter((_, i) => i % 3 === 0).slice(0, 6)) {
      const r = await Promise.allSettled([bookPublic(t.slug, guest(at)), bookPublic(other.slug, guest(at))]);
      expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      for (const x of r) if (x.status === "rejected") expect(String(x.reason.message)).toMatch(/took that time/);
    }
  }, 30_000);

  it("counts a day's meetings for all of them, and is never a group", async () => {
    const { a, ids } = await three();
    const t = await type(a, { name: "Once a day", hostIds: ids, together: true, dailyMax: 1 });
    const at = (await publicSlots(t.slug, ...window())).at(-2)!;
    await bookPublic(t.slug, guest(at));
    const day = dayKey(new Date(at), a.actor.timezone);
    expect((await publicSlots(t.slug, ...window())).filter((s) => dayKey(new Date(s), a.actor.timezone) === day)).toEqual([]);
    const [g] = await systemDb().select().from(outboundBookingTypes).where(eq(outboundBookingTypes.id, (await type(a, { name: "Demo", how: "video", place: "https://meet.test/x", hostIds: ids, together: true, seats: 5 })).id));
    expect(g.together).toBe(false);
    const [one] = await systemDb().select().from(outboundBookingTypes).where(eq(outboundBookingTypes.id, (await type(a, { name: "Alone", together: true })).id));
    expect(one.together).toBe(false);
  });
});
