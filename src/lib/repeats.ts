import { TZDate } from "@date-fns/tz";

/** Meetings and to-dos that come back. Everything is worked out in the business's own time, so 10 AM stays 10 AM when the clocks change. */

const wall = (d: Date, tz: string) => {
  const x = new TZDate(d.getTime(), tz);
  return { y: x.getFullYear(), m: x.getMonth(), d: x.getDate(), h: x.getHours(), min: x.getMinutes() };
};
type Wall = ReturnType<typeof wall>;
const instant = (w: Wall, tz: string) => new Date(new TZDate(w.y, w.m, w.d, w.h, w.min, 0, tz).getTime());
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const dayNumber = (w: Wall) => Date.UTC(w.y, w.m, w.d) / 86400_000;

// ---- Meetings ----

export const MEET_EVERY = { week: "Every week", weeks2: "Every 2 weeks", weeks4: "Every 4 weeks", month: "Every month" } as const;
export type MeetEvery = keyof typeof MEET_EVERY;
export const MEET_EVERY_KEYS = Object.keys(MEET_EVERY) as [MeetEvery, ...MeetEvery[]];
/** How many can be booked in one go. None is more than a year away. */
export const MOST_MEETINGS: Record<MeetEvery, number> = { week: 26, weeks2: 26, weeks4: 13, month: 12 };
export type Repeat = { every: MeetEvery; times: number };
const WEEKS = { week: 1, weeks2: 2, weeks4: 4 } as const;

/** Which Tuesday of the month it is, from 1. 5 stands for the last one, because most months have no fifth. */
const nth = (day: number) => Math.min(5, Math.ceil(day / 7));

/** The dates of a meeting that repeats, the first one included. A monthly one keeps its weekday: every second Tuesday. */
export function repeatDates(first: Date, r: Repeat, tz: string): Date[] {
  const w = wall(first, tz);
  return Array.from({ length: r.times }, (_, i) => {
    if (i === 0) return first;
    if (r.every !== "month") return instant({ ...w, d: w.d + i * 7 * WEEKS[r.every] }, tz);
    const [y, m] = [w.y + Math.floor((w.m + i) / 12), (w.m + i) % 12];
    const weekday = new Date(Date.UTC(w.y, w.m, w.d)).getUTCDay();
    const n = nth(w.d);
    if (n === 5) {
      const end = daysIn(y, m);
      return instant({ ...w, y, m, d: end - ((new Date(Date.UTC(y, m, end)).getUTCDay() - weekday + 7) % 7) }, tz);
    }
    return instant({ ...w, y, m, d: 1 + ((weekday - new Date(Date.UTC(y, m, 1)).getUTCDay() + 7) % 7) + (n - 1) * 7 }, tz);
  });
}

/** "Every month, on the second Tuesday". The day is only said where it isn't clear from the first date. */
export function repeatWords(every: MeetEvery, first: Date | string, tz: string): string {
  if (every !== "month") return MEET_EVERY[every];
  const at = new Date(first);
  const day = new Intl.DateTimeFormat("en", { timeZone: tz, weekday: "long" }).format(at);
  return `Every month, on the ${["first", "second", "third", "fourth", "last"][nth(wall(at, tz).d) - 1]} ${day}`;
}

/** Moves other dates by as many days as one was moved, to its new time of day. */
export function movedAlong(from: Date, to: Date, tz: string): (d: Date) => Date {
  const [a, b] = [wall(from, tz), wall(to, tz)];
  const days = dayNumber(b) - dayNumber(a);
  return (d) => {
    const w = wall(d, tz);
    return instant({ ...w, d: w.d + days, h: b.h, min: b.min }, tz);
  };
}

// ---- To-dos ----

export const TASK_EVERY = { day: "Every day", week: "Every week", weeks2: "Every 2 weeks", month: "Every month", months3: "Every 3 months", year: "Every year" } as const;
export type TaskEvery = keyof typeof TASK_EVERY;
export const TASK_EVERY_KEYS = Object.keys(TASK_EVERY) as [TaskEvery, ...TaskEvery[]];
/** `day` is the day of the month it was made for, so the 31st comes back after a short month. */
export type TaskRepeat = { every: TaskEvery; day: number };
export const taskRepeat = (every: TaskEvery, due: Date, tz: string): TaskRepeat => ({ every, day: wall(due, tz).d });

/** When it's due again: the next date in its rhythm that's still ahead. */
export function nextDue(due: Date, r: TaskRepeat, tz: string, now: Date): Date {
  const w = wall(due, tz);
  const step = (i: number) => {
    if (r.every === "day" || r.every === "week" || r.every === "weeks2") return instant({ ...w, d: w.d + i * { day: 1, week: 7, weeks2: 14 }[r.every] }, tz);
    const months = w.m + i * { month: 1, months3: 3, year: 12 }[r.every];
    const [y, m] = [w.y + Math.floor(months / 12), months % 12];
    return instant({ ...w, y, m, d: Math.min(r.day, daysIn(y, m)) }, tz);
  };
  // One that was left for years skips straight to about now instead of counting every day.
  const length = { day: 1, week: 7, weeks2: 14, month: 31, months3: 92, year: 366 }[r.every] * 86400_000;
  let i = Math.max(1, Math.floor((now.getTime() - due.getTime()) / length) - 1);
  while (step(i) <= now) i++;
  return step(i);
}

/** Lists show a repeating meeting once: the next one, and how many come after it. Rows go in soonest first. */
export function onceEach<R extends { seriesId: string | null }>(rows: R[]): (R & { after: number })[] {
  const left = new Map<string, number>();
  for (const r of rows) if (r.seriesId) left.set(r.seriesId, (left.get(r.seriesId) ?? 0) + 1);
  const seen = new Set<string>();
  return rows.filter((r) => !r.seriesId || (!seen.has(r.seriesId) && !!seen.add(r.seriesId))).map((r) => ({ ...r, after: r.seriesId ? left.get(r.seriesId)! - 1 : 0 }));
}

/**
 * "Every week, 5 more after this". Null for a meeting by itself, and for the last one of its kind. No weekday, because
 * one that was moved would say the wrong one.
 */
export const moreWords = (m: { repeats: MeetEvery | null; after: number }) => (m.repeats && m.after > 0 ? `${MEET_EVERY[m.repeats]}, ${m.after} more after this` : null);

/** "every month", to finish a sentence with. */
export const taskWords = (r: Pick<TaskRepeat, "every"> | null) => (r ? TASK_EVERY[r.every].toLowerCase() : null);
