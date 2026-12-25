import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, eq, isNotNull } from "drizzle-orm";
import { addDays } from "date-fns";
import { systemDb } from "@/server/db/client";
import { memberships } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { loadActor } from "@/server/auth/context";
import { appUrl } from "@/lib/app-url";
import { buildIcs, type IcsEvent } from "@/lib/ics";
import { defineCommand, query } from "../_core/command";
import { forbidden } from "../_core/errors";
import type { Actor } from "../_core/actor";
import { calendarJobs } from "../jobs";

/**
 * A private calendar subscription link for each team member. Add it to Google, Apple or Outlook Calendar and their
 * booked jobs stay up to date there. It shows the same jobs as the app does for that person (technicians see only
 * their own), with no prices and no private notes.
 */

/** The member's own link, or null if they haven't made one. */
export async function myCalendarFeed(actor: Actor) {
  if (!actor.membershipId) return null;
  return query(actor, null, async (tx) => {
    const [m] = await tx.select({ token: memberships.calendarToken }).from(memberships).where(eq(memberships.id, actor.membershipId!));
    return m?.token ? { url: `${appUrl()}/api/calendar/${m.token}.ics` } : null;
  });
}

/** Make (or replace) the link. Replacing it stops the old one working. */
export const rotateCalendarFeed = defineCommand({
  name: "calendar.rotateFeed",
  permission: "calendar.view",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    if (!actor.membershipId) throw forbidden();
    const token = generateToken(24);
    await tx.update(memberships).set({ calendarToken: token }).where(eq(memberships.id, actor.membershipId));
    return { url: `${appUrl()}/api/calendar/${token}.ics` };
  },
});

export const stopCalendarFeed = defineCommand({
  name: "calendar.stopFeed",
  permission: "calendar.view",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    if (!actor.membershipId) throw forbidden();
    await tx.update(memberships).set({ calendarToken: null }).where(eq(memberships.id, actor.membershipId));
    return {};
  },
});

/** The calendar file for a link, or null if the link is unknown or the person no longer has access. */
export async function calendarFeedFor(token: string, now: Date = new Date()): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) return null;
  const [m] = await systemDb()
    .select({ userId: memberships.userId, organizationId: memberships.organizationId })
    .from(memberships)
    .where(and(eq(memberships.calendarToken, token), isNotNull(memberships.calendarToken), eq(memberships.status, "active")));
  if (!m) return null;
  // The same person, role and visibility rules as the app: loadActor only returns active members of live businesses.
  const actor = await loadActor(m.userId, m.organizationId);
  if (!actor || actor.organizationId !== m.organizationId || !actor.permissions.length) return null;
  let rows;
  try {
    rows = (await calendarJobs(actor, addDays(now, -14), addDays(now, 180))).scheduled;
  } catch {
    return null; // lost the calendar permission since the link was made
  }
  const events: IcsEvent[] = [];
  for (const j of rows) {
    if (!j.startsAt || !j.endsAt) continue;
    const what = j.title?.trim() || "Job";
    events.push({
      uid: `job-${j.id}@squall`,
      start: j.startsAt,
      end: j.endsAt,
      summary: `${what}: ${j.customerName}`,
      location: j.address,
      description: [`Job #${j.number}`, j.customerPhone ? `Phone: ${j.customerPhone}` : null, `${appUrl()}/jobs/${j.id}`].filter(Boolean).join("\n"),
      url: `${appUrl()}/jobs/${j.id}`,
    });
  }
  // Meetings booked on the outbound agency's booking pages. Empty for everyone else.
  const { isGroupSlot, meetingsForFeed } = await import("../outbound/bookings");
  const groups = new Map<string, Awaited<ReturnType<typeof meetingsForFeed>>>();
  for (const b of await meetingsForFeed(m.userId, m.organizationId, addDays(now, -14), addDays(now, 180))) groups.set(b.slot, [...(groups.get(b.slot) ?? []), b]);
  for (const [slot, [b, ...more]] of groups) {
    // A group is one meeting on the calendar, with who's coming inside it.
    if (isGroupSlot(slot)) {
      const all = [b, ...more];
      events.push({ uid: `group-${createHash("sha256").update(`${slot}|${m.userId}`).digest("hex").slice(0, 32)}@squall`, start: b.startsAt, end: b.endsAt, summary: `${b.title}: ${all.length} ${all.length === 1 ? "person" : "people"}`, location: b.place, description: [...all.map((x) => x.contactName ?? x.company ?? "Prospect"), `${appUrl()}/outbound/bookings`].join("\n"), url: `${appUrl()}/outbound/bookings` });
      continue;
    }
    events.push({ uid: `meeting-${b.id}@squall`, start: b.startsAt, end: b.endsAt, summary: `${b.title}: ${b.contactName ?? b.company ?? "Prospect"}`, location: b.how === "phone" ? null : b.place, description: [b.company, b.phone ? `Phone: ${b.phone}` : null, `${appUrl()}/outbound/prospects/${b.prospectId}`].filter(Boolean).join("\n"), url: `${appUrl()}/outbound/prospects/${b.prospectId}` });
  }
  return buildIcs(`${actor.organizationName} jobs`, events, now);
}
