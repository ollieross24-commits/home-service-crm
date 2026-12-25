import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { outboundActivity, outboundBookings, outboundProspects, outboundWaitlist } from "@/server/db/schema";
import { addProspect, bookForProspect, bookPublic, cancelGroup, guestCancel, guestMove, joinWaitlist, leaveWaitlist, listWaiting, publicPlaces, publicSlots, removeWaiting, saveBookingType, tellWaiting, waitByToken } from "@/server/domain/outbound";
import { signId } from "@/server/security/signed";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string; text?: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" }, secret: null } : null) }));
beforeEach(() => { process.env.RESEND_API_KEY = "re_test"; mail.sent.length = 0; });
afterEach(() => { delete process.env.RESEND_API_KEY; });

type Agency = Awaited<ReturnType<typeof createAgency>>;
const ALL = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]]));
const group = (a: Agency, o: Record<string, unknown> = {}) => saveBookingType.orThrow(a.actor, { name: "Workshop", minutes: 60, stepMinutes: 60, how: "video", place: "https://meet.example.test/x", hostIds: [a.owner.id], hours: ALL, noticeHours: 1, seats: 2, waitlist: true, reminders: [], ...o } as never);
const window = () => [new Date().toISOString(), new Date(Date.now() + 12 * 86400_000).toISOString()] as const;
let n = 0;
const guest = (at: string, o: Record<string, unknown> = {}) => ({ at, timezone: "America/Toronto", name: "Gail Guest", company: "Gail's", email: `g${++n}-${Date.now()}@x.test`, ...o });
const wait = (at: string, email: string, o: Record<string, unknown> = {}) => ({ at, timezone: "America/Vancouver", name: "Wes Waiter", company: "", email, ...o });
const rows = (a: Agency) => systemDb().select().from(outboundWaitlist).where(eq(outboundWaitlist.organizationId, a.organizationId));
const about = (to: string, s: RegExp) => mail.sent.filter((m) => m.to === to && s.test(m.subject));
const linkIn = (m: { text?: string }) => m.text!.match(/\/b\/w\/([\w.~-]+)/)![1];

/** A group of two with both places taken. */
async function full(o: Record<string, unknown> = {}, name?: string) {
  const a = await createAgency(name);
  const t = await group(a, o);
  const at = (await publicSlots(t.slug, ...window())).at(-1)!;
  const [one, two] = [await bookPublic(t.slug, guest(at)), await bookPublic(t.slug, guest(at))];
  return { a, t, at, one, two, left: async () => (await publicPlaces(t.slug, ...window())).find((x) => x.at === at)?.left };
}

describe("a full group", () => {
  it("is shown as full only when the page has a waitlist", async () => {
    const on = await full();
    expect(await on.left()).toBe(0);
    expect(await publicSlots(on.t.slug, ...window())).not.toContain(on.at);
    const off = await full({ waitlist: false });
    expect(await off.left()).toBeUndefined();
    await expect(joinWaitlist(off.t.slug, wait(off.at, "x@x.test"))).rejects.toThrow(/not found/i);
    // One at a time is never full: it's just gone.
    const a = await createAgency();
    const solo = await group(a, { seats: 1 });
    const at = (await publicSlots(solo.slug, ...window()))[4];
    await bookPublic(solo.slug, guest(at));
    expect((await publicPlaces(solo.slug, ...window())).find((x) => x.at === at)).toBeUndefined();
  });

  it("takes people on the list, once each, and says the same whoever they are", async () => {
    const { a, t, at, one } = await full();
    expect(await joinWaitlist(t.slug, wait(at, "Wes@Wait.test"))).toBeUndefined();
    expect(await joinWaitlist(t.slug, wait(at, "wes@wait.test"))).toBeUndefined();
    expect(await rows(a)).toHaveLength(1);
    const [m, ...more] = about("wes@wait.test", /On the waitlist/);
    expect(more).toHaveLength(0);
    expect(m.text).toMatch(/P[SD]T/);
    const [p] = await systemDb().select().from(outboundProspects).where(and(eq(outboundProspects.organizationId, a.organizationId), eq(outboundProspects.email, "wes@wait.test")));
    expect(p).toMatchObject({ consentBasis: "inquiry", contactName: "Wes Waiter" });
    expect((await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, p.id))).map((x) => x.title)).toContain("Joined the waitlist for Workshop");
    expect(await waitByToken(linkIn(m))).toMatchObject({ state: "waiting", title: "Workshop" });
    // Somebody who's coming already isn't put on it, and isn't told so.
    const [b] = await systemDb().select({ email: outboundProspects.email }).from(outboundBookings).innerJoin(outboundProspects, eq(outboundProspects.id, outboundBookings.prospectId)).where(eq(outboundBookings.organizationId, a.organizationId)).limit(1);
    expect(await joinWaitlist(t.slug, wait(at, b.email!))).toBeUndefined();
    expect(await rows(a)).toHaveLength(1);
    expect(one.token).toBeTruthy();
  });

  it("only takes times that are really full", async () => {
    const { a, t, at } = await full();
    const free = (await publicSlots(t.slug, ...window()))[0];
    await expect(joinWaitlist(t.slug, wait(free, "a@x.test"))).rejects.toThrow(/just opened/);
    await expect(joinWaitlist(t.slug, wait(new Date(new Date(at).getTime() + 7 * 60_000).toISOString(), "a@x.test"))).rejects.toThrow(/can't be booked/);
    await expect(joinWaitlist(t.slug, wait("2020-01-01T10:00:00Z", "a@x.test"))).rejects.toThrow(/can't be booked/);
    await expect(joinWaitlist("nope", wait(at, "a@x.test"))).rejects.toThrow();
    expect(await rows(a)).toHaveLength(0);
    expect(mail.sent.filter((m) => m.to === "a@x.test")).toHaveLength(0);
  });
});

describe("when a place opens", () => {
  it("tells everybody waiting once, the first to book has it, and the rest hear about the next one", async () => {
    const { a, t, at, one, two } = await full();
    await joinWaitlist(t.slug, wait(at, "first@wait.test"));
    await joinWaitlist(t.slug, wait(at, "second@wait.test"));
    expect(await tellWaiting(new Date(), a.organizationId)).toBe(0);
    await guestCancel(one.token!, "");
    const [m] = about("first@wait.test", /A place opened/);
    expect(about("second@wait.test", /A place opened/)).toHaveLength(1);
    expect(await tellWaiting(new Date(), a.organizationId)).toBe(0);
    const w = (await waitByToken(linkIn(m)))!;
    expect(w.state).toBe("open");
    const q = new URLSearchParams(w.take.split("?")[1]);
    expect(q.get("at")).toBe(at);
    await bookPublic(t.slug, guest(at, { email: "first@wait.test", prospect: q.get("p") }));
    expect((await waitByToken(linkIn(m)))!.state).toBe("booked");
    const rest = (await rows(a)).filter((r) => !r.ended);
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ toldAt: null, told: 1 });
    await guestCancel(two.token!, "");
    expect(about("second@wait.test", /A place opened/)).toHaveLength(2);
    expect(about("first@wait.test", /A place opened/)).toHaveLength(1);
  });

  it("hears about it when somebody moves away, and stops after five", async () => {
    const { a, t, at, one } = await full();
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    const other = (await publicSlots(t.slug, ...window()))[0];
    for (let i = 0; i < 7; i++) {
      await guestMove(one.token!, other);
      await guestMove(one.token!, at);
    }
    expect(about("w@wait.test", /A place opened/)).toHaveLength(5);
    expect((await rows(a))[0].told).toBe(5);
  });

  it("the timer finds a place that opened by itself", async () => {
    const { a, t, at } = await full();
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    // Held for a payment that never came.
    const [b] = await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId)).limit(1);
    await systemDb().update(outboundBookings).set({ status: "held", heldUntil: new Date(Date.now() + 60_000) }).where(eq(outboundBookings.id, b.id));
    expect(await tellWaiting(new Date(), a.organizationId)).toBe(0);
    await systemDb().update(outboundBookings).set({ heldUntil: new Date(Date.now() - 60_000) }).where(eq(outboundBookings.id, b.id));
    expect(await tellWaiting()).toBeGreaterThanOrEqual(1);
    expect(about("w@wait.test", /A place opened/)).toHaveLength(1);
  });

  it("nobody is told by a page that's off, or too late to book", async () => {
    const { a, t, at, one } = await full();
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    await group(a, { id: t.id, active: false });
    await guestCancel(one.token!, "");
    expect(about("w@wait.test", /A place opened/)).toHaveLength(0);
    expect((await waitByToken(linkIn(about("w@wait.test", /waitlist/)[0])))!.state).toBe("closed");
    await group(a, { id: t.id });
    expect(await tellWaiting(new Date(new Date(at).getTime() - 30 * 60_000), a.organizationId)).toBe(0);
    expect(await tellWaiting(new Date(), a.organizationId)).toBe(1);
  });

  it("two rounds at once send one email", async () => {
    const { a, t, at, one } = await full();
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    await systemDb().update(outboundBookings).set({ status: "canceled" }).where(and(eq(outboundBookings.organizationId, a.organizationId), eq(outboundBookings.status, "booked")));
    await Promise.all([1, 2, 3].map(() => tellWaiting(new Date(), a.organizationId)));
    expect(about("w@wait.test", /A place opened/)).toHaveLength(1);
    expect(one).toBeTruthy();
  });

  it("canceling for everyone ends the wait when the time stays closed, and opens it when not", async () => {
    for (const close of [true, false]) {
      const { a, t, at } = await full();
      await joinWaitlist(t.slug, wait(at, "w@wait.test"));
      const [b] = await systemDb().select().from(outboundBookings).where(eq(outboundBookings.organizationId, a.organizationId)).limit(1);
      mail.sent.length = 0;
      await cancelGroup(a.actor, { id: b.id, reason: "The flu {{first_name}}", close });
      expect(about("w@wait.test", /Canceled/)).toHaveLength(close ? 1 : 0);
      expect(about("w@wait.test", /A place opened/)).toHaveLength(close ? 0 : 1);
      expect((await rows(a))[0].ended).toBe(close ? "canceled" : null);
      if (close) expect(about("w@wait.test", /Canceled/)[0].text).toContain("The flu");
    }
  });
});

describe("leaving, and the team", () => {
  it("leaves with their own link only, and hears nothing more", async () => {
    const { a, t, at, one } = await full();
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    const token = linkIn(about("w@wait.test", /waitlist/)[0]);
    const [w] = await rows(a);
    for (const bad of [`${token}x`, signId("meeting", w.id), "x"]) {
      expect(await waitByToken(bad)).toBeNull();
      await expect(leaveWaitlist(bad)).rejects.toThrow();
    }
    await leaveWaitlist(token);
    await leaveWaitlist(token);
    expect((await waitByToken(token))!.state).toBe("left");
    await guestCancel(one.token!, "");
    expect(about("w@wait.test", /A place opened/)).toHaveLength(0);
    expect((await systemDb().select().from(outboundActivity).where(eq(outboundActivity.prospectId, w.prospectId))).filter((x) => x.title.startsWith("Left the waitlist"))).toHaveLength(1);
    // They can come back.
    await bookPublic(t.slug, guest(at));
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    expect((await rows(a)).filter((r) => !r.ended)).toHaveLength(1);
  });

  it("gives somebody a place, or takes them off", async () => {
    const { a, t, at, one } = await full();
    await joinWaitlist(t.slug, wait(at, "x@wait.test"));
    await joinWaitlist(t.slug, wait(at, "y@wait.test"));
    const list = await listWaiting(a.actor);
    expect(list.map((w) => w.contactName)).toEqual(["Wes Waiter", "Wes Waiter"]);
    await expect(bookForProspect(a.actor, { prospectId: list[0].prospectId, typeId: t.id, at })).rejects.toThrow();
    await guestCancel(one.token!, "");
    await bookForProspect(a.actor, { prospectId: list[0].prospectId, typeId: t.id, at });
    expect((await listWaiting(a.actor)).map((w) => w.id)).toEqual([list[1].id]);
    await removeWaiting.orThrow(a.actor, { id: list[1].id });
    expect(await listWaiting(a.actor)).toEqual([]);
  });

  it("stays inside one business, and inside what each person may see", async () => {
    const { a, t, at } = await full();
    await joinWaitlist(t.slug, wait(at, "w@wait.test"));
    const [w] = await rows(a);
    const other = await createAgency("Other");
    expect(await listWaiting(other.actor)).toEqual([]);
    await removeWaiting(other.actor, { id: w.id });
    expect((await rows(a))[0].ended).toBeNull();
    const plain = await createOrgWithOwner();
    await expect(listWaiting(plain.actor)).rejects.toThrow();
    const viewer = await addMember(a.actor, "viewer", "Vi Viewer").catch(() => null);
    if (viewer) expect((await removeWaiting(viewer.actor, { id: w.id })).ok).toBe(false);
  });

  it("doesn't fill in details when the address on record was only typed by a visitor", async () => {
    const { a, t, at } = await full();
    const { id } = await addProspect.orThrow(a.actor, { company: "Real", contactName: "Rae Real", email: "rae@real.test" } as never);
    await joinWaitlist(t.slug, wait(at, "rae@real.test"));
    const token = linkIn(about("rae@real.test", /waitlist/)[0]);
    expect((await waitByToken(token))!.take).toContain("&p=");
    await systemDb().update(outboundProspects).set({ unchecked: ["email"] }).where(eq(outboundProspects.id, id));
    expect((await waitByToken(token))!.take).not.toContain("&p=");
  });
});
