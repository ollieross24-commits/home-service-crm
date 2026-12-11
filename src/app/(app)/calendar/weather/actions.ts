"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor } from "@/server/auth/context";
import { scheduleJob } from "@/server/domain/jobs";
import type { ActionState } from "@/lib/action-state";

const Moves = z
  .array(z.object({ id: z.uuid(), startsAt: z.iso.datetime({ offset: true }) }))
  .min(1)
  .max(50);

export type WeatherMoveData = { moved: string[]; failed: { id: string; message: string }[] };

/**
 * Moves jobs off bad-weather days to the times picked on the rain-day board, one at a time. Only the time changes:
 * the same people, crew and length stay, and the usual booking checks apply. Customers aren't messaged.
 */
export async function moveJobsForWeatherAction(input: { id: string; startsAt: string }[]): Promise<ActionState> {
  const parsed = Moves.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Those times couldn't be read. Refresh the page and try again.", at: Date.now() };
  const actor = await requireActor();
  const data: WeatherMoveData = { moved: [], failed: [] };
  for (const m of parsed.data) {
    const res = await scheduleJob(actor, { id: m.id, startsAt: m.startsAt });
    if (res.ok) data.moved.push(m.id);
    // The board has no "book anyway", so drop that part of the booking-window message.
    else data.failed.push({ id: m.id, message: res.error.message.replace(/ Choose another time, or book anyway\.$/, "") });
  }
  if (data.moved.length) {
    for (const p of ["/calendar", "/calendar/weather", "/calendar/route", "/dashboard", "/jobs", "/field"]) revalidatePath(p);
    for (const id of data.moved) revalidatePath(`/jobs/${id}`);
  }
  return { ok: data.failed.length === 0, at: Date.now(), data };
}
