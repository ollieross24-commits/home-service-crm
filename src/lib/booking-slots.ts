import { TZDate } from "@date-fns/tz";

/** Working out which times to offer on a booking page. No database code. */

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
export const DAY_LABEL: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
/** Open times per weekday as ["09:00", "17:00"] pairs. A missing or empty day is closed. */
export type Hours = Partial<Record<Day, [string, string][]>>;
export const OFFICE_HOURS: Hours = Object.fromEntries(["mon", "tue", "wed", "thu", "fri"].map((d) => [d, [["09:00", "17:00"]]]));

export const MEET_HOW = { phone: "Phone call", video: "Video call", in_person: "In person" } as const;
export type MeetHow = keyof typeof MEET_HOW;

export type Question = { id: string; label: string; required: boolean };
export type Reminder = { minutes: number; channel: "email" | "sms" };
export const REMINDER_TIMES = [
  { minutes: 2880, label: "2 days before" },
  { minutes: 1440, label: "1 day before" },
  { minutes: 180, label: "3 hours before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 15, label: "15 minutes before" },
] as const;

type Span = { start: Date; end: Date };
export type SlotRules = { minutes: number; stepMinutes: number; bufferMinutes: number; noticeHours: number; horizonDays: number; dailyMax: number | null; hours: Hours; timezone: string };

const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const weekday = (y: number, m: number, d: number): Day => DAYS[(new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7];

/** Start times that fit the open hours between two moments, before looking at anyone's calendar. */
export function openStarts(r: SlotRules, from: Date, to: Date, now: Date): Date[] {
  const first = Math.max(from.getTime(), now.getTime() + r.noticeHours * 3600_000);
  const last = Math.min(to.getTime(), now.getTime() + r.horizonDays * 86400_000);
  const out: Date[] = [];
  if (first >= last) return out;
  const day = new TZDate(first, r.timezone);
  for (let i = 0; i < 400; i++) {
    // Walk calendar days, not 24-hour steps, so the day the clocks change keeps its hours.
    const d = new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate() + i));
    const [y, m, dd] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
    if (new TZDate(y, m, dd, 0, 0, 0, r.timezone).getTime() >= last) break;
    for (const [open, close] of r.hours[weekday(y, m, dd)] ?? []) {
      for (let t = mins(open); t + r.minutes <= mins(close); t += r.stepMinutes) {
        const at = new TZDate(y, m, dd, Math.floor(t / 60), t % 60, 0, r.timezone);
        // A time the clocks skip over comes back as another time. Leave it out.
        if (at.getHours() * 60 + at.getMinutes() !== t) continue;
        if (at.getTime() >= first && at.getTime() < last) out.push(new Date(at.getTime()));
      }
    }
  }
  return out;
}

/** Whether one person can take a meeting at `start`: nothing overlaps it, with the breather kept on both sides. */
export function isFree(start: Date, r: Pick<SlotRules, "minutes" | "bufferMinutes">, busy: Span[]): boolean {
  const a = start.getTime() - r.bufferMinutes * 60_000;
  const b = start.getTime() + (r.minutes + r.bufferMinutes) * 60_000;
  return !busy.some((s) => s.start.getTime() < b && s.end.getTime() > a);
}

/** "2026-12-24" in a time zone, for grouping times by day. */
export const dayKey = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export const validZone = (tz: string | null | undefined): tz is string => {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
