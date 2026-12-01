import { addDays, addMonths, addWeeks, differenceInCalendarDays, format, parseISO } from "date-fns";

export type Frequency = "monthly" | "biweekly" | "quarterly" | "three_per_year" | "twice_per_year" | "annually" | "custom";
export type Unit = "days" | "weeks" | "months";

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  monthly: "Monthly",
  biweekly: "Every 2 weeks",
  quarterly: "Quarterly",
  three_per_year: "3 times a year",
  twice_per_year: "Twice a year",
  annually: "Once a year",
  custom: "Custom",
};

export function interval(freq: Frequency, every?: number | null, unit?: Unit | null): { n: number; unit: Unit } {
  switch (freq) {
    case "monthly":
      return { n: 1, unit: "months" };
    case "biweekly":
      return { n: 2, unit: "weeks" };
    case "quarterly":
      return { n: 3, unit: "months" };
    case "three_per_year":
      return { n: 4, unit: "months" };
    case "twice_per_year":
      return { n: 6, unit: "months" };
    case "annually":
      return { n: 12, unit: "months" };
    case "custom":
      if (!every || every < 1 || !unit) throw new Error("Custom frequency needs a number and unit");
      return { n: every, unit };
  }
}

const step = (d: Date, n: number, unit: Unit) => (unit === "months" ? addMonths(d, n) : unit === "weeks" ? addWeeks(d, n) : addDays(d, n));

/** End date (exclusive) of a term. */
export function termEnd(startDate: string, termMonths: number) {
  return format(addMonths(parseISO(startDate), termMonths), "yyyy-MM-dd");
}

/**
 * Visit due dates for a term: start, start+interval, ... while < end.
 * Months are added from the start each time (not chained), so Jan 31 → Feb 28 → Mar 31 doesn't drift.
 */
export function visitDates(startDate: string, endDate: string, freq: Frequency, every?: number | null, unit?: Unit | null): string[] {
  const { n, unit: u } = interval(freq, every, unit);
  const start = parseISO(startDate);
  const end = parseISO(endDate);
  const out: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const d = step(start, n * i, u);
    if (d >= end) break;
    out.push(format(d, "yyyy-MM-dd"));
  }
  return out;
}

/** Visits in a year at this frequency (for annualizing revenue). */
export function visitsPerYear(freq: Frequency, every?: number | null, unit?: Unit | null): number {
  const { n, unit: u } = interval(freq, every, unit);
  if (u === "months") return 12 / n;
  if (u === "weeks") return 52 / n;
  return 365 / n;
}

export function daysUntil(date: string, today: string) {
  return differenceInCalendarDays(parseISO(date), parseISO(today));
}
