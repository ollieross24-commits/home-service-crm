import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export function nowIn(tz: string) {
  return new TZDate(Date.now(), tz);
}

export function formatInTz(date: Date | string | number, tz: string, fmt: string) {
  return format(new TZDate(new Date(date).getTime(), tz), fmt);
}

export function greeting(tz: string) {
  const h = nowIn(tz).getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** Today's local date in a time zone as YYYY-MM-DD. */
export function todayIso(tz: string) {
  return format(nowIn(tz), "yyyy-MM-dd");
}

/** True for a real calendar date written YYYY-MM-DD (so not, say, February 30th), e.g. from a `?date=` link. */
export function isIsoDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^(19|20)\d\d-\d\d-\d\d$/.test(s)) return false;
  const t = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(s);
}

/** The calendar date `n` days from `day`, both YYYY-MM-DD. Plain date arithmetic, so no time zone can shift it. */
export function shiftIsoDay(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "9:00 – 11:30 AM", or "11:00 AM – 1:00 PM" across noon, on the clock of a time zone. */
export function timeRangeInTz(start: Date | string | number, end: Date | string | number, tz: string) {
  const same = formatInTz(start, tz, "a") === formatInTz(end, tz, "a");
  return `${formatInTz(start, tz, same ? "h:mm" : "h:mm a")} – ${formatInTz(end, tz, "h:mm a")}`;
}

/** "2027-01-08" as "Jan 8, 2027". Anything that isn't a plain calendar date comes back as it was. */
export function formatDay(day: string): string;
export function formatDay(day: string | null | undefined): string | null;
export function formatDay(day: string | null | undefined) {
  if (!isIsoDay(day)) return day ?? null;
  const [y, m, d] = day.split("-").map(Number);
  return format(new Date(y, m - 1, d), "MMM d, yyyy");
}

/** "Jan 1 – 14, 2027", with the month or year repeated only when it changes. */
export function formatDayRange(from: string, to: string) {
  if (!isIsoDay(from) || !isIsoDay(to)) return `${from} – ${to}`;
  if (from === to) return formatDay(from);
  const [y, m, d] = from.split("-").map(Number);
  const start = new Date(y, m - 1, d);
  const end = formatDay(to);
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${formatDay(from)} – ${end}`;
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${format(start, "MMM d")} – ${end}`;
  return `${format(start, "MMM d")} – ${end.replace(/^\w+ /, "")}`;
}
