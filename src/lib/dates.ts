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
