import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { bookingHelp } from "@/server/domain/weather";
import { formatInTz, shiftIsoDay, todayIso } from "@/lib/dates";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { moveNote } from "@/lib/weather-words";
import type { BookingWeather } from "@/app/(app)/jobs/booking-weather";

const Query = z.object({
  addressId: z.uuid().optional(),
  jobId: z.uuid().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  /** The picked start as the form shows it, in the business's time zone: "2026-12-14T09:00". */
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
  minutes: z.coerce.number().int().min(15).max(16 * 60).optional(),
  /** Who's booked on it (people and crew members), comma-separated. */
  people: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : []))
    .pipe(z.array(z.uuid()).max(50)),
});

/**
 * The forecast and the best times for the booking form, as the owner picks a time. It's a GET, not a Server Action,
 * so a slow forecast never holds up the form's own save.
 */
export async function GET(req: NextRequest) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "calendar.schedule")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const q = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return NextResponse.json({ error: "bad request" }, { status: 400 });

  const tz = actor.timezone;
  const startsAt = q.data.at ? localInputToIso(q.data.at, tz) : null;
  const help = await bookingHelp(actor, {
    addressId: q.data.addressId,
    lat: q.data.lat,
    lng: q.data.lng,
    jobId: q.data.jobId,
    startsAt,
    durationMinutes: q.data.minutes,
    assigneeIds: q.data.people,
  });

  const today = todayIso(tz);
  const noon = (day: string) => `${day}T12:00:00Z`;
  const dayName = (day: string, long: boolean) =>
    day === today ? "Today" : long && day === shiftIsoDay(today, 1) ? "Tomorrow" : formatInTz(noon(day), "UTC", long ? "EEE, MMM d" : "EEE");
  // A suggestion on the picked day is only there to get away from its weather.
  const dodging = help.slot && help.slot.verdict.level !== "ok" && q.data.at ? { day: q.data.at.slice(0, 10), view: help.slot } : null;

  const data: BookingWeather = {
    at: help.at,
    slot: help.slot,
    days: help.days.map((d) => ({
      day: d.day,
      name: dayName(d.day, false),
      date: formatInTz(noon(d.day), "UTC", "EEEE, MMM d"),
      open: formatInTz(d.from, tz, "HH:mm"),
      view: d.summary ? { summary: d.summary, verdict: d.verdict } : null,
    })),
    moves: help.moves.map((m) => ({
      local: isoToLocalInput(m.start, tz),
      day: dayName(m.day, true),
      time: formatInTz(m.start, tz, "h:mm a"),
      note: moveNote(m, dodging),
      view: m.view,
    })),
  };
  return NextResponse.json(data, { headers: { "cache-control": "private, no-store" } });
}
