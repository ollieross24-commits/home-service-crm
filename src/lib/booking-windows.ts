import { fmtTz } from "@/lib/tz-input";

/**
 * Online booking: which times a customer is offered, and how they're worded. Customers don't book a time on the dot. They
 * pick an arrival window, and the business reaches out to confirm. Kept free of the database so it can be tested.
 */

/** What the business can change about how it looks to customers booking online. */
export const ONLINE_WINDOW_CHOICES = [60, 90, 120, 180, 240] as const;
export const DEFAULT_WINDOW_MINUTES = 120;
export const DEFAULT_MAX_PER_DAY = 2;
export const MAX_PER_DAY_LIMIT = 8;

export type OnlineDay = {
  /** Local day, yyyy-MM-dd. */
  date: string;
  /** "full" days show as fully booked, whether they're really full or the business blocked them. */
  state: "open" | "full";
  /** True when the business already has a job booked close to this customer that day. Only a yes or no: nothing about whose. */
  nearby?: boolean;
  /** Start times (ISO) of the windows on offer, earliest first. */
  slots: string[];
};

/**
 * The windows to show for one day: at most `max`, spread across the day's open ones instead of the first few, so a
 * wide-open calendar doesn't read as empty. The same open times always give the same picks, so refreshing the page
 * can't be used to see how many are really free. Picks never overlap.
 */
export function pickWindows(starts: readonly number[], max: number, windowMs: number, prefer: readonly number[] = []): number[] {
  const open = [...new Set(starts)].sort((a, b) => a - b);
  const cap = Math.max(0, Math.floor(max));
  if (!cap || !open.length) return [];
  if (prefer.length) {
    // Jobs already booked nearby: offer the windows closest in time to them, so the day stays one tidy run.
    const gap = (s: number) => Math.min(...prefer.map((p) => Math.abs(s - p)));
    const ranked = [...open].sort((a, b) => gap(a) - gap(b) || a - b);
    const chosen: number[] = [];
    for (const s of ranked) {
      if (chosen.length >= cap) break;
      if (chosen.every((c) => Math.abs(c - s) >= windowMs)) chosen.push(s);
    }
    return chosen.sort((a, b) => a - b);
  }
  const picked: number[] = [];
  for (let i = 0; i < cap; i++) {
    const target = cap === 1 ? 0 : Math.round((i * (open.length - 1)) / (cap - 1));
    const floor = picked.length ? picked[picked.length - 1] + windowMs : -Infinity;
    // From the spread position onward, then back to the earliest one that still fits.
    const next = open.slice(target).find((s) => s >= floor) ?? open.find((s) => s >= floor && !picked.includes(s));
    if (next === undefined) break;
    picked.push(next);
  }
  return picked.sort((a, b) => a - b);
}

/** "9:00 – 11:00 AM", or "11:00 AM – 1:00 PM" when the window crosses noon. */
export function windowLabel(startIso: string | Date, minutes: number, tz: string): string {
  const start = new Date(startIso);
  const s = fmtTz(start, tz, "h:mm a");
  const e = fmtTz(new Date(start.getTime() + minutes * 60_000), tz, "h:mm a");
  const [sTime, sPart] = s.split(" ");
  const [eTime, ePart] = e.split(" ");
  return sPart === ePart ? `${sTime} – ${eTime} ${ePart}` : `${s} – ${e}`;
}

/** "Tuesday, December 15, between 9:00 and 11:00 AM" for sentences. */
export function windowSentence(startIso: string | Date, minutes: number, tz: string): string {
  return `${fmtTz(startIso, tz, "EEEE, MMMM d")}, between ${windowLabel(startIso, minutes, tz).replace(" – ", " and ")}`;
}

/** What a day's button says under its date. */
export function dayAvailability(day: OnlineDay): string {
  if (day.state === "full" || !day.slots.length) return "Fully booked";
  return day.slots.length === 1 ? "1 time left" : `${day.slots.length} times`;
}

type Words = { first: string; company: string; when: string };

/**
 * What the owner might send once they've dealt with a request. Never sent for them: it goes into a text or email the
 * owner opens and sends from their own phone.
 */
export function bookingMessage(kind: "confirmed" | "other_time" | "declined" | "checking", w: Words): string {
  const hi = `Hi ${w.first || "there"}, it's ${w.company}.`;
  if (kind === "confirmed") return `${hi} You're confirmed for ${w.when}. We'll be there within that window. Reply here if anything changes.`;
  if (kind === "other_time") return `${hi} Thanks for booking online. We can't do ${w.when}, but we've booked you for a different time: `;
  if (kind === "declined") return `${hi} Thanks for booking online. We can't make ${w.when} work. When else are you free?`;
  return `${hi} Thanks for booking online for ${w.when}. Just checking that works for you.`;
}
