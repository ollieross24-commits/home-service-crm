"use server";
import { requireActor } from "@/server/auth/context";
import { addWorkDays, removeWorkDays, requestTimeOff, setAvailability } from "@/server/domain/people";
import { fromResult, safeAction } from "@/server/actions/run";

const PATH = "/availability";

export async function addWorkDaysAction(input: { userId: string; days: string[]; start: string | null; end: string | null; note: string | null }) {
  return safeAction(async () => fromResult(await addWorkDays(await requireActor(), input), undefined, PATH));
}

export async function removeWorkDaysAction(input: { userId: string; days: string[] }) {
  return safeAction(async () => fromResult(await removeWorkDays(await requireActor(), input), undefined, PATH));
}

export async function saveWeeklyAction(input: { userId: string; slots: { weekday: number; start: string; end: string }[] }) {
  return safeAction(async () => fromResult(await setAvailability(await requireActor(), input), undefined, [PATH, `/team/${input.userId}`]));
}

/** Turns picked days into time-off requests, one per run of back-to-back days. */
export async function cantWorkAction(input: { userId: string; days: string[]; reason: string | null }) {
  return safeAction(async () => {
    const actor = await requireActor();
    const days = [...new Set(input.days)].sort();
    const runs: [string, string][] = [];
    for (const d of days) {
      const last = runs.at(-1);
      const next = last && new Date(Date.parse(`${last[1]}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      if (last && next === d) last[1] = d;
      else runs.push([d, d]);
    }
    for (const [startsOn, endsOn] of runs) {
      const r = await requestTimeOff(actor, { userId: input.userId, startsOn, endsOn, reason: input.reason ?? undefined });
      if (!r.ok) return fromResult(r);
    }
    // Asking for a day off takes back any "I can work" for the same day.
    await removeWorkDays(actor, { userId: input.userId, days });
    return fromResult({ ok: true, data: null }, undefined, PATH);
  });
}
