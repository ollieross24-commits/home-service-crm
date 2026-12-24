import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays, addMinutes } from "date-fns";
import { goodTime } from "./outbound-workflows";

/** A message or a workflow for many people that goes to some of them at a time. */
export const BATCH_EVERY = { "15m": "15 minutes", "30m": "30 minutes", "1h": "hour", "2h": "2 hours", "4h": "4 hours", "1d": "day", "2d": "2 days", "7d": "week" } as const;
export type BatchEvery = keyof typeof BATCH_EVERY;
export const batchInput = z.object({
  size: z.coerce.number({ error: "Say how many at a time" }).int("Use a whole number").min(1, "Send at least 1 at a time").max(1000, "Send at most 1,000 at a time"),
  every: z.enum(Object.keys(BATCH_EVERY) as [BatchEvery, ...BatchEvery[]]),
  /** Only Monday to Friday, 9 to 5, in the business's own time. */
  working: z.boolean().default(false),
});
export type Batches = z.output<typeof batchInput>;

const HOURS = { id: "w", type: "window" as const, days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" };
const weekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

/** When each batch goes. The clock time stays the same from day to day, also when the clocks change. */
export function batchTimes(from: Date, people: number, b: Batches, tz: string): Date[] {
  const n = Number.parseInt(b.every);
  const days = b.every.endsWith("d");
  const step = b.every.endsWith("h") ? n * 60 : n;
  const out: Date[] = [];
  let at = b.working ? goodTime(HOURS, tz, from) : from;
  for (let left = people; left > 0; left -= b.size) {
    out.push(new Date(at.getTime()));
    if (days) {
      let next = addDays(new TZDate(at.getTime(), tz), n);
      while (b.working && weekend(next)) next = addDays(next, 1);
      at = next;
    } else {
      const next = addMinutes(new Date(at.getTime()), step);
      at = b.working ? goodTime(HOURS, tz, next) : next;
    }
  }
  return out;
}

/** "25 every hour, Monday to Friday from 9 to 5" */
export const batchWords = (b: Batches) => `${b.size.toLocaleString("en")} every ${BATCH_EVERY[b.every]}${b.working ? ", Monday to Friday from 9 to 5" : ""}`;
