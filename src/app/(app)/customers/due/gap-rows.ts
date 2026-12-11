import type { GapSuggestion } from "@/server/domain/rebook/gaps";
import { shiftIsoDay, todayIso } from "@/lib/dates";
import { toE164 } from "@/lib/phone";
import { dueLabel, nearbyMessage } from "@/lib/rebook";
import { kmLabel } from "@/lib/route-day";
import { fmtTz } from "@/lib/tz-input";
import type { GapRowData } from "./due-list";

/**
 * One "On the way" suggestion, worded for the page. `withDay` adds the day to the time (the route planner already
 * shows its day), `withPerson` says whose route it joins (the route planner shows it per person).
 */
export function gapRow(g: GapSuggestion, o: { tz: string; business: string; withDay: boolean; withPerson: boolean }): GapRowData {
  const c = g.customer;
  const today = todayIso(o.tz);
  const time = fmtTz(g.start, o.tz, "h:mm a");
  const dayName = g.day === today ? "Today" : g.day === shiftIsoDay(today, 1) ? "Tomorrow" : fmtTz(g.start, o.tz, "EEE, MMM d");
  const when = g.day === today ? "today" : g.day === shiftIsoDay(today, 1) ? "tomorrow" : `on ${fmtTz(g.start, o.tz, "EEEE, MMM d")}`;
  const job = `#${g.near.number} ${g.near.customerName}`;
  const book = new URLSearchParams({ customer: c.id, again: c.lastJobId, start: g.start.toISOString(), minutes: String(g.minutes) });
  if (g.person) book.set("people", g.person.id);
  return {
    id: c.id,
    name: c.name,
    due: dueLabel(c.daysPastDue),
    bucket: c.bucket,
    when: o.withDay ? `${dayName} · ${time}` : time,
    who: o.withPerson && g.person ? `with ${g.person.name}` : null,
    near: g.near.km < 0.15 ? `Next door to ${job}` : `${kmLabel(g.near.km)} from ${job}`,
    adds: g.detourKm < 0.5 ? "right on the way" : `adds about ${kmLabel(g.detourKm)}`,
    view: g.view,
    book: `/jobs/new?${book.toString()}`,
    phone: c.phone ? toE164(c.phone) : null,
    smsOk: c.smsOptIn,
    message: nearbyMessage({ firstName: c.firstName ?? c.name.split(" ")[0] ?? null, business: o.business, lastService: c.lastTitle, when, time }),
  };
}
