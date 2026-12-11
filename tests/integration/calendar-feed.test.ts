import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { calendarFeedFor, myCalendarFeed, rotateCalendarFeed, stopCalendarFeed } from "@/server/domain/calendar/feed";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

type Actor = Awaited<ReturnType<typeof createOrgWithOwner>>["actor"];
const tokenOf = (url: string) => url.split("/api/calendar/")[1].replace(/\.ics$/, "");

async function job(actor: Actor, name: string, at: Date, assigneeIds: string[] = []) {
  const c = await createCustomer(actor, { firstName: name, lastName: "Feed", phone: `90255501${name === "Mine" ? "01" : "02"}`, address: { line1: `${name} St`, city: "Charlottetown", province: "PE" } });
  if (!c.ok) throw new Error(c.error.message);
  const j = await createJob(actor, { customerId: c.data.id, title: "House wash", internalNotes: "SECRET gate code 4411", items: [{ name: "House wash", quantity: 1, unitPriceCents: 987654, taxRateBps: 0, durationMinutes: 60 }], startsAt: at.toISOString(), assigneeIds });
  if (!j.ok) throw new Error(j.error.message);
  return j.data.id;
}

describe("calendar subscription link", () => {
  it("people make, replace and turn off their own link; unknown or malformed links get nothing", async () => {
    const o = await createOrgWithOwner("Feed Washes");
    expect(await myCalendarFeed(o.actor)).toBeNull();
    const a = await rotateCalendarFeed.orThrow(o.actor, {});
    expect(a.url).toMatch(/\/api\/calendar\/[A-Za-z0-9_-]+\.ics$/);
    expect((await myCalendarFeed(o.actor))?.url).toBe(a.url);
    expect(await calendarFeedFor(tokenOf(a.url))).toContain("BEGIN:VCALENDAR");
    const b = await rotateCalendarFeed.orThrow(o.actor, {});
    expect(b.url).not.toBe(a.url);
    expect(await calendarFeedFor(tokenOf(a.url))).toBeNull();
    expect(await calendarFeedFor(tokenOf(b.url))).not.toBeNull();
    expect(await calendarFeedFor("short")).toBeNull();
    expect(await calendarFeedFor("x".repeat(40))).toBeNull();
    await stopCalendarFeed.orThrow(o.actor, {});
    expect(await myCalendarFeed(o.actor)).toBeNull();
    expect(await calendarFeedFor(tokenOf(b.url))).toBeNull();
  });

  it("owner's feed lists every booked job; a technician's lists only their own; no prices or private notes", async () => {
    const o = await createOrgWithOwner("Visibility Washes");
    const tara = await addMember(o.actor, "technician", "Tara Tech");
    const at = businessSlot(3, 10);
    const later = new Date(at.getTime() + 3 * 3600_000);
    const mine = await job(o.actor, "Mine", at, [tara.user.id]);
    const other = await job(o.actor, "Other", later);

    const ownerFeed = (await calendarFeedFor(tokenOf((await rotateCalendarFeed.orThrow(o.actor, {})).url)))!;
    expect(ownerFeed).toContain(`UID:job-${mine}@squall`);
    expect(ownerFeed).toContain(`UID:job-${other}@squall`);

    const techFeed = (await calendarFeedFor(tokenOf((await rotateCalendarFeed.orThrow(tara.actor, {})).url)))!;
    expect(techFeed).toContain(`UID:job-${mine}@squall`);
    expect(techFeed).not.toContain(`UID:job-${other}@squall`);
    expect(techFeed).toContain("LOCATION:Mine St\\, Charlottetown");
    expect(techFeed).toContain("SUMMARY:House wash: Mine Feed");
    for (const f of [ownerFeed, techFeed]) {
      expect(f).not.toMatch(/9876|98\.76|SECRET|4411/);
    }
  });

  it("stops working when the person is deactivated", async () => {
    const o = await createOrgWithOwner("Gone Washes");
    const tara = await addMember(o.actor, "technician", "Tara Gone");
    const url = (await rotateCalendarFeed.orThrow(tara.actor, {})).url;
    expect(await calendarFeedFor(tokenOf(url))).not.toBeNull();
    await systemDb().update(memberships).set({ status: "deactivated" }).where(eq(memberships.userId, tara.user.id));
    expect(await calendarFeedFor(tokenOf(url))).toBeNull();
  });
});
