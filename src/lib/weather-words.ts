import { shiftIsoDay } from "./dates";
import type { WxView } from "./weather";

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
