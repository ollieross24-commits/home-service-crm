import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, format, startOfMonth, startOfQuarter, startOfYear } from "date-fns";

export const RANGE_OPTIONS = [
  { value: "month", label: "This month" },
  { value: "lastmonth", label: "Last month" },
  { value: "quarter", label: "This quarter" },
  { value: "lastquarter", label: "Last quarter" },
  { value: "year", label: "This year" },
  { value: "lastyear", label: "Last year" },
] as const;

/** Local date range [from, to) as YYYY-MM-DD plus UTC instants for timestamp columns. */
export function resolveRange(key: string | undefined, tz: string, custom?: { from?: string; to?: string }) {
  const now = new TZDate(new Date().getTime(), tz);
  let from: Date, to: Date;
  if (custom?.from && custom?.to && /^\d{4}-\d{2}-\d{2}$/.test(custom.from) && /^\d{4}-\d{2}-\d{2}$/.test(custom.to)) {
    from = new TZDate(`${custom.from}T00:00:00`, tz);
    to = addDays(new TZDate(`${custom.to}T00:00:00`, tz), 1);
  } else
    switch (key) {
      case "lastmonth":
        from = addMonths(startOfMonth(now), -1);
        to = startOfMonth(now);
        break;
      case "quarter":
        from = startOfQuarter(now);
        to = addMonths(from, 3);
        break;
      case "lastquarter":
        from = addMonths(startOfQuarter(now), -3);
        to = startOfQuarter(now);
        break;
      case "year":
        from = startOfYear(now);
        to = addMonths(from, 12);
        break;
      case "lastyear":
        from = addMonths(startOfYear(now), -12);
        to = startOfYear(now);
        break;
      default:
        from = startOfMonth(now);
        to = addMonths(from, 1);
    }
  const f = new TZDate(from.getTime(), tz);
  const t = new TZDate(to.getTime(), tz);
  f.setHours(0, 0, 0, 0);
  t.setHours(0, 0, 0, 0);
  return { from: format(f, "yyyy-MM-dd"), to: format(t, "yyyy-MM-dd"), fromIso: new Date(f.getTime()).toISOString(), toIso: new Date(t.getTime()).toISOString(), label: `${format(f, "MMM d, yyyy")} – ${format(addDays(t, -1), "MMM d, yyyy")}` };
}
