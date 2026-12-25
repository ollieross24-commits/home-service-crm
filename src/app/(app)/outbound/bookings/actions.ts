"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { Repeat } from "@/lib/repeats";
import { formatInTz } from "@/lib/dates";
import { andList } from "@/lib/utils";

const PAGE = "/outbound/bookings";
const done = (message: string, prospectId?: string | null): ActionState => {
  revalidatePath(PAGE);
  if (prospectId) revalidatePath(`/outbound/prospects/${prospectId}`);
  return { ok: true, message, at: Date.now() };
};

export async function addCalendarAction(url: string): Promise<ActionState> {
  return safeAction(async () => {
    await o.addCalendar(await requireActor(), String(url));
    return done("Calendar connected");
  });
}
export async function removeCalendarAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.removeCalendar(await requireActor(), { id }), "Calendar disconnected", [PAGE]));
}

export type TypeForm = Parameters<typeof o.saveBookingType>[1];
export async function saveTypeAction(v: TypeForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveBookingType(await requireActor(), v), "Booking page saved", [PAGE]));
}
export async function deleteTypeAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteBookingType(await requireActor(), { id }), "Booking page deleted", [PAGE]));
}
export async function blockAction(v: { title: string; startsAt: string; endsAt: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.blockTime(await requireActor(), v), "Time blocked", [PAGE]));
}
export async function unblockAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.unblockTime(await requireActor(), { id }), "Time opened again", [PAGE]));
}
export async function finishMeetingAction(id: string, status: "done" | "no_show", prospectId: string | null): Promise<ActionState> {
  return safeAction(async () => {
    await o.finishMeeting.orThrow(await requireActor(), { id, status });
    return done(status === "done" ? "Marked as shown up" : "Marked as a no-show", prospectId);
  });
}
export async function cancelBookingAction(id: string, reason: string, prospectId: string | null, rest = false): Promise<ActionState> {
  return safeAction(async () => {
    const { changed } = await o.changeMeetingByTeam(await requireActor(), { id, cancel: reason, rest });
    return done(changed === 1 ? "Meeting canceled" : `${changed} meetings canceled`, prospectId);
  });
}
/** "Not Jan 5 and Jan 12: those weren't free." */
const without = (dates: Date[], tz: string, what: string) => (dates.length ? `. ${andList(dates.map((d) => formatInTz(d, tz, "MMM d")))} ${what}` : "");
export async function moveBookingAction(id: string, moveTo: string, rest: boolean, prospectId: string | null): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const { changed, stayed } = await o.changeMeetingByTeam(actor, { id, moveTo, rest });
    return done(`${changed === 1 ? "Meeting moved" : `${changed} meetings moved`}${without(stayed, actor.timezone, stayed.length === 1 ? "stays where it is, because the new time wasn't free" : "stay where they are, because the new time wasn't free")}`, prospectId);
  });
}
export async function cancelGroupAction(id: string, reason: string, close: boolean): Promise<ActionState> {
  return safeAction(async () => {
    const { people } = await o.cancelGroup(await requireActor(), { id: String(id), reason: String(reason), close: close === true });
    return done(people === 1 ? "Meeting canceled. 1 person is told" : `Meeting canceled. ${people} people are told`);
  });
}
export async function removeWaitingAction(id: string, prospectId: string): Promise<ActionState> {
  return safeAction(async () => {
    await o.removeWaiting.orThrow(await requireActor(), { id: String(id) });
    return done("Taken off the waitlist", String(prospectId));
  });
}
export async function finishGroupAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    const { people } = await o.finishGroup.orThrow(await requireActor(), { id: String(id) });
    return done(people === 1 ? "1 person marked as shown up" : `${people} people marked as shown up`);
  });
}
export async function teamSlotsAction(typeId: string, from: string, to: string): Promise<string[]> {
  return o.teamSlots(await requireActor(), String(typeId), String(from), String(to));
}
export async function moveSlotsForTeamAction(typeId: string, from: string, to: string, id: string, rest: boolean): Promise<string[]> {
  return o.teamSlots(await requireActor(), String(typeId), String(from), String(to), { id: String(id), rest: rest === true });
}
export async function seriesPreviewAction(v: { prospectId: string; typeId: string; at: string } & Repeat) {
  return o.seriesPreview(await requireActor(), v);
}
export async function bookMeetingAction(prospectId: string, typeId: string, at: string, repeat: Repeat | null = null): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const { count, skipped } = await o.bookForProspect(actor, { prospectId, typeId, at, repeat });
    return done(`${count === 1 ? "Meeting booked" : `${count} meetings booked`}${without(skipped, actor.timezone, skipped.length === 1 ? "wasn't free" : "weren't free")}`, prospectId);
  });
}
