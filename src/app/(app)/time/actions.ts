"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { addTimeEntry, approveTimeEntries, clockIn, clockOut, editTimeEntry, toggleBreak } from "@/server/domain/people";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import { localInputToIso } from "@/lib/tz-input";
import type { ActionState } from "@/lib/action-state";

function done(res: Awaited<ReturnType<typeof clockIn>> | Awaited<ReturnType<typeof clockOut>> | Awaited<ReturnType<typeof toggleBreak>>, msg: string) {
  revalidatePath("/time");
  revalidatePath("/field");
  return fromResult(res, msg);
}

export async function clockInAction(loc: { lat: number; lng: number } | null) {
  return done(await clockIn(await requireActor(), { lat: loc?.lat, lng: loc?.lng }), "Clocked in");
}
export async function clockOutAction(loc: { lat: number; lng: number } | null) {
  return done(await clockOut(await requireActor(), { lat: loc?.lat, lng: loc?.lng }), "Clocked out");
}
export async function breakAction() {
  const r = await toggleBreak(await requireActor(), {});
  return done(r, r.ok && r.data.onBreak ? "Break started" : "Back to work");
}

export async function saveEntryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd) as Record<string, string>;
    const base = { userId: o.userId, clockInAt: localInputToIso(o.clockInAt, actor.timezone) ?? "", clockOutAt: localInputToIso(o.clockOutAt, actor.timezone) ?? "", breakMinutes: o.breakMinutes || "0", note: o.note };
    const res = o.id ? await editTimeEntry(actor, { ...base, id: o.id } as never) : await addTimeEntry(actor, base as never);
    return fromResult(res, "Time saved", "/time");
  });
}

export async function approveAction(ids: string[]) {
  return fromResult(await approveTimeEntries(await requireActor(), { ids }), "Approved", "/time");
}
