"use client";
import { useSyncExternalStore } from "react";
import { formatDistanceToNow, formatDistanceToNowStrict } from "date-fns";

const subscribe = (cb: () => void) => {
  const t = setInterval(cb, 30000);
  return () => clearInterval(t);
};
/** Rounded to 30 s so repeated reads between ticks are equal. */
const snapshot = () => Math.floor(Date.now() / 30000);

/**
 * "5 minutes ago", computed in the browser only. Rendering it on the server too would sometimes produce different
 * text from the browser (a minute ticks over) and break hydration.
 */
export function TimeAgo({ date, suffix = true, strict = false }: { date: string | Date; suffix?: boolean; strict?: boolean }) {
  const tick = useSyncExternalStore(subscribe, snapshot, () => null);
  if (tick === null) return <span suppressHydrationWarning>…</span>;
  const d = new Date(date);
  return <time dateTime={d.toISOString()}>{strict ? formatDistanceToNowStrict(d, { addSuffix: suffix }) : formatDistanceToNow(d, { addSuffix: suffix })}</time>;
}
