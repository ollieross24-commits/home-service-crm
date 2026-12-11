import { shiftIsoDay } from "./dates";
import type { WxRules, WxView } from "./weather";

/** What the weather will do, in a few words that fit "the forecast calls for …": "heavy rain", "strong wind". */
export function badWeatherPhrase(v: WxView): string {
  const first = v.verdict.reasons[0] ?? "";
  if (first === "Thunderstorms") return "thunderstorms";
  if (first.startsWith("Wind")) return "strong wind";
  if (first.startsWith("Only")) return v.summary.hi != null && v.summary.hi < 0 ? "temperatures below freezing" : "very cold weather";
  const wet = first.split(",")[0]?.trim();
  return (wet || v.summary.sky.label).toLowerCase();
}

/**
 * Why a suggested time is a good one, in a few words: "2.1 km from #1043 Ann Lee", "3 other jobs that day".
 * `dodging` is the booked day and its weather, when the suggestion is there to get away from it.
 */
export function moveNote(
  m: { day: string; near: { label: string; km: number } | null; booked: number },
  dodging: { day: string; view: WxView } | null,
): string {
  if (dodging && m.day === dodging.day) {
    const first = dodging.view.verdict.reasons[0] ?? "";
    return `Same day, ${first.startsWith("Wind") ? "less wind" : first.startsWith("Only") ? "warmer hours" : "drier hours"}`;
  }
  if (m.near) return `${m.near.km < 1 ? "Under 1" : m.near.km.toFixed(m.near.km < 10 ? 1 : 0)} km from ${m.near.label}`;
  if (m.booked) return `${m.booked} other ${m.booked === 1 ? "job" : "jobs"} that day`;
  return "Nothing else booked that day";
}

/**
 * A local day in words for a customer text: "today", "tomorrow", or the long date ("Monday, Dec 14").
 * `long` is the day already formatted in the business's time zone.
 */
export function dayWords(day: string, today: string, long: string): string {
  if (day === today) return "today";
  if (day === shiftIsoDay(today, 1)) return "tomorrow";
  return long;
}

/**
 * The text an owner sends from their own phone to move a visit off a bad-weather day. Nothing sends it for them:
 * it only fills in an sms: link.
 */
export function rainCheckText(o: {
  firstName: string | null;
  business: string;
  /** When the visit is now, in words: "today", "tomorrow", "Saturday, Dec 12". */
  bookedDay: string;
  weather: string;
  /** The proposed new time in words ("Monday, Dec 14 at 9:00 AM"), or null to ask the customer. */
  newTime: string | null;
}): string {
  const hi = o.firstName ? `Hi ${o.firstName}` : "Hi";
  const who = o.business ? `, it's ${o.business}` : "";
  const ask = o.newTime ? `Would ${o.newTime} work instead?` : "What day works best for you instead?";
  return `${hi}${who}. The forecast for ${o.bookedDay} calls for ${o.weather}, so we'd like to move your visit. ${ask}`;
}

/** A business's warning limits, to follow "Warns at": "3 mm of rain, 35 km/h wind, or below 0°". Empty when nothing warns. */
export function rulesWords(r: WxRules): string {
  const parts = [r.rainMm != null && `${r.rainMm} mm of rain`, r.windKmh != null && `${r.windKmh} km/h wind`, r.coldC != null && `below ${r.coldC}°`];
  return new Intl.ListFormat("en", { type: "disjunction" }).format(parts.filter((p): p is string => Boolean(p)));
}
