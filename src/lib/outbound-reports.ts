import { TZDate } from "@date-fns/tz";

/** How the outbound report cuts up time. No database code, so the chart and the numbers agree. */

export const REPORT_DAYS = [7, 30, 90, 365] as const;
export type ReportDays = (typeof REPORT_DAYS)[number];
export const readDays = (v: string | undefined): ReportDays => REPORT_DAYS.find((d) => String(d) === v) ?? 30;

const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Days for a week or month, weeks for 90 days, calendar months for a year. `to` is the day after the last one. */
export function bucketsOf(from: string, days: ReportDays): { from: string; to: string }[] {
  const end = plus(from, days);
  const out: { from: string; to: string }[] = [];
  let at = from;
  while (at < end) {
    let to = plus(at, days <= 30 ? 1 : 7);
    if (days === 365) {
      const [y, m] = at.split("-").map(Number);
      to = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    }
    out.push({ from: at, to: to > end ? end : to });
    at = to;
  }
  return out;
}

const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...o }).format(new Date(`${day}T12:00:00Z`));
export function bucketLabel(b: { from: string; to: string }, days: ReportDays, short = false): string {
  if (days === 365) return fmt(b.from, short ? { month: "short" } : { month: "long", year: "numeric" });
  if (days === 7) return fmt(b.from, short ? { weekday: "short" } : { weekday: "long", month: "short", day: "numeric" });
  if (short || days === 30) return fmt(b.from, { month: "short", day: "numeric" });
  return `${fmt(b.from, { month: "short", day: "numeric" })} to ${fmt(plus(b.to, -1), { month: "short", day: "numeric" })}`;
}

/** Round numbers for the axis, from 0 to at least the biggest value. */
export function axis(max: number, whole = true): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  if (whole) step = Math.max(1, Math.round(step));
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

export function change(now: number, before: number): { text: string; up: boolean } | null {
  if (!before || now === before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return { text: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, up: now > before };
}

/** The report by email: every Monday, or on the first of the month, at 8 in the morning. */
export const MAIL_EVERY = { week: "Every Monday", month: "On the 1st of the month" } as const;
export type MailEvery = keyof typeof MAIL_EVERY;
/** The latest time it should have gone out by now, and the next one after that. */
export function mailTimes(every: MailEvery, tz: string, now: Date): { last: Date; next: Date } {
  const t = new TZDate(now.getTime(), tz);
  const at = (step: number) => {
    const d = every === "week" ? new TZDate(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() + 6) % 7) + step * 7, 8, 0, 0, tz) : new TZDate(t.getFullYear(), t.getMonth() + step, 1, 8, 0, 0, tz);
    return new Date(d.getTime());
  };
  const here = at(0);
  return here <= now ? { last: here, next: at(1) } : { last: at(-1), next: here };
}
