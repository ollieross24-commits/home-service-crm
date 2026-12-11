/**
 * "Due for service": works out how often each customer books and when they're due again.
 * Pure functions so the list, the customer page and the tests all agree.
 */
import { fmtTz } from "./tz-input";

/** Jobs closer together than this are one visit split over a few days, not a repeat booking. */
export const SAME_VISIT_DAYS = 7;
export const MIN_CADENCE_DAYS = 14;
export const MAX_CADENCE_DAYS = 730;
/** Customers whose last visit is older than this are treated as gone and left off the list. */
export const LOST_AFTER_DAYS = 1095;

/** The repeat intervals the owner can pick for customers who've only had one visit. */
export const REBOOK_CHOICES = [
  { days: 30, label: "Every month" },
  { days: 91, label: "Every 3 months" },
  { days: 182, label: "Every 6 months" },
  { days: 365, label: "Every year" },
  { days: 730, label: "Every 2 years" },
] as const;

/**
 * How often a customer usually books: the median gap between their visits. With no repeat visits yet, the
 * business's default is used instead (`learned: false`).
 */
export function cadenceDays(gapsDays: readonly number[], fallbackDays: number): { days: number; learned: boolean } {
  const gaps = gapsDays.filter((d) => Number.isFinite(d) && d >= SAME_VISIT_DAYS).sort((a, b) => a - b);
  if (gaps.length === 0) return { days: fallbackDays, learned: false };
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return { days: Math.round(Math.min(MAX_CADENCE_DAYS, Math.max(MIN_CADENCE_DAYS, median))), learned: true };
}

/** The owner's saved default, or a sensible one for the trade: detailing comes back quarterly, most others yearly. */
export function defaultRebookDays(industries: readonly string[], saved?: number | null): number {
  if (saved && saved >= MIN_CADENCE_DAYS && saved <= MAX_CADENCE_DAYS) return Math.round(saved);
  if (industries.length > 0 && industries.every((i) => i === "car_detailing")) return 91;
  return 365;
}

export type DueBucket = "due" | "overdue" | "soon";

export const DUE_BUCKETS: { key: DueBucket; title: string; description: string }[] = [
  { key: "due", title: "Due now", description: "Their usual time has come in the last month. They're expecting to hear from you." },
  { key: "overdue", title: "Overdue", description: "More than a month past their usual time. Worth a call before someone else gets the job." },
  { key: "soon", title: "Coming up", description: "Due in the next month. Get them on the schedule early." },
];

/** Where a customer sits, from how many days past their due date they are (negative = not due yet). */
export function dueBucket(daysPastDue: number): DueBucket | null {
  if (daysPastDue > 30) return "overdue";
  if (daysPastDue >= 0) return "due";
  if (daysPastDue >= -30) return "soon";
  return null;
}

/** "every 2 weeks", "every 3 months", "every year". */
export function everyLabel(days: number): string {
  if (days < 49) {
    const weeks = Math.max(2, Math.round(days / 7));
    return `every ${weeks} weeks`;
  }
  const months = Math.round(days / 30.44);
  if (months === 12) return "every year";
  if (months % 12 === 0) return `every ${months / 12} years`;
  return months === 1 ? "every month" : `every ${months} months`;
}

/** "3 weeks overdue", "due today", "due in 5 days". */
export function dueLabel(daysPastDue: number): string {
  const d = Math.round(daysPastDue);
  if (d === 0) return "due today";
  const n = Math.abs(d);
  const span = n < 14 ? `${n} day${n === 1 ? "" : "s"}` : n < 60 ? `${Math.round(n / 7)} weeks` : `${Math.round(n / 30.44)} months`;
  return d > 0 ? `${span} overdue` : `due in ${span}`;
}

/** One customer's place in the rebooking cycle, as the customer page gets it. */
export type RebookState = {
  visits: number;
  lastAt: Date;
  lastJobId: string;
  everyDays: number;
  learned: boolean;
  dueAt: Date;
  daysPastDue: number;
  bucket: DueBucket | null;
  /** No visit in over three years, so they're left off Due for service. */
  lost: boolean;
  /** Their next booked job. `at` is null while it isn't on the calendar yet. */
  next: { jobId: string; at: Date | null } | null;
  onPlan: boolean;
  /** Snoozed (or not coming back) until this date. */
  hiddenUntil: Date | null;
  neverBack: boolean;
};

export type RebookWords = {
  label: string;
  tone: "success" | "primary" | "neutral" | "warning" | "danger";
  /** How often they come back and when they last did. */
  detail: string;
  /** The one thing worth doing next: book them again, put them back on the list, or close out an old visit. */
  action: "book" | "show" | "open" | null;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The customer page's "next service" line. A booked visit wins, then a plan, then being hidden from the list;
 * otherwise it's when they're due.
 */
export function rebookWords(r: RebookState, o: { tz: string; now?: Date }): RebookWords {
  const now = o.now ?? new Date();
  const year = fmtTz(now, o.tz, "yyyy");
  const day = (d: Date) => fmtTz(d, o.tz, fmtTz(d, o.tz, "yyyy") === year ? "MMM d" : "MMM d, yyyy");
  const ymd = (d: Date) => fmtTz(d, o.tz, "yyyy-MM-dd");
  const detail = `${r.learned ? `Usually ${everyLabel(r.everyDays)}` : `${cap(everyLabel(r.everyDays))} by default`} · Last visit ${day(r.lastAt)}`;
  const say = (label: string, tone: RebookWords["tone"], action: RebookWords["action"]): RebookWords => ({ label, tone, detail, action });

  if (r.next) {
    if (!r.next.at) return say("Visit booked, no date yet", "success", null);
    const when = ymd(r.next.at);
    const today = ymd(now);
    if (when < today) return say(`Visit on ${day(r.next.at)} not marked done`, "warning", "open");
    return say(when === today ? "Next visit today" : `Next visit ${day(r.next.at)}`, "success", null);
  }
  if (r.onPlan) return say("On a service plan", "primary", null);
  if (r.neverBack) return say("Not coming back", "neutral", "show");
  if (r.hiddenUntil) return say(`Snoozed until ${day(r.hiddenUntil)}`, "neutral", "show");
  if (r.lost) return say(`No visit in over ${Math.round(LOST_AFTER_DAYS / 365)} years`, "neutral", "book");
  if (r.bucket === "overdue") return say(cap(dueLabel(r.daysPastDue)), "danger", "book");
  if (r.bucket === "due") return say(cap(dueLabel(r.daysPastDue)), "warning", "book");
  if (r.bucket === "soon") return say(cap(dueLabel(r.daysPastDue)), "primary", "book");
  return say(`Next due ${day(r.dueAt)}`, "neutral", "book");
}

/** A friendly first message the owner sends from their own phone or email. They can change it before sending. */
export function rebookMessage(o: { firstName: string | null; business: string; lastService: string | null; monthsSince: number }): string {
  const hi = o.firstName ? `Hi ${o.firstName}` : "Hi";
  const since = o.monthsSince >= 2 ? `It's been about ${o.monthsSince} months since` : "It's almost time for";
  const what = o.lastService ? ` your ${o.lastService.toLowerCase()}` : o.monthsSince >= 2 ? " your last visit" : " your next visit";
  return `${hi}, it's ${o.business}. ${since}${what}. Want me to get you on the schedule?`;
}

/**
 * The text for a customer due for service when a route already booked passes close by: "We'll be in your area on
 * Thursday, Dec 17. Would 1:30 PM work for your next window cleaning?". `when` is "today", "tomorrow" or
 * "on Thursday, Dec 17".
 */
export function nearbyMessage(o: { firstName: string | null; business: string; lastService: string | null; when: string; time: string }): string {
  const hi = o.firstName ? `Hi ${o.firstName}` : "Hi";
  const what = o.lastService ? `your next ${o.lastService.toLowerCase()}` : "your next visit";
  return `${hi}, it's ${o.business}. We'll be in your area ${o.when}. Would ${o.time} work for ${what}?`;
}
