"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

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
export async function cancelBookingAction(id: string, reason: string, prospectId: string | null): Promise<ActionState> {
  return safeAction(async () => {
    await o.changeMeetingByTeam(await requireActor(), { id, cancel: reason });
    return done("Meeting canceled", prospectId);
  });
}
export async function cancelGroupAction(id: string, reason: string, close: boolean): Promise<ActionState> {
  return safeAction(async () => {
    const { people } = await o.cancelGroup(await requireActor(), { id: String(id), reason: String(reason), close: close === true });
    return done(people === 1 ? "Meeting canceled. 1 person is told" : `Meeting canceled. ${people} people are told`);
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
export async function bookMeetingAction(prospectId: string, typeId: string, at: string): Promise<ActionState> {
  return safeAction(async () => {
    await o.bookForProspect(await requireActor(), { prospectId, typeId, at });
    return done("Meeting booked", prospectId);
  });
}
