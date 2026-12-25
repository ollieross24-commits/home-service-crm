import "server-only";
import { calendarUrl } from "@/lib/calendar-busy";
import { siteAddress } from "@/lib/site-check";
import { REAL, Refused, get, type Deps } from "./site-fetch";

/** Opens the private calendar address somebody pasted, under the same rules as any address typed by hand. */

export type CalendarAnswer = { ok: true; text: string } | { ok: false; why: string };
const MOST = 10_000_000;
const TIME = 10_000;
/** The address is the only key to the calendar, so it never travels without encryption. */
const address = (raw: string) => {
  const u = siteAddress(raw, 1000);
  return u?.startsWith("https://") ? u : null;
};
/** The address to keep, or null when it can't be one. */
export const calendarAddress = (raw: string) => address(calendarUrl(raw));

export async function openCalendar(raw: string, deps: Deps = REAL): Promise<CalendarAnswer> {
  let url = calendarAddress(raw);
  if (!url) return { ok: false, why: "That isn't a calendar address. It starts with https:// or webcal://." };
  const signal = AbortSignal.timeout(TIME);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const r = await get(url, deps, signal, { agent: "SquallCalendar", accept: "text/calendar, */*;q=0.5", most: MOST });
      if (r.location && r.status >= 300 && r.status < 400) {
        const next: string | null = URL.canParse(r.location, url) ? address(new URL(r.location, url).toString()) : null;
        if (!next) return { ok: false, why: "That address leads somewhere that can't be opened." };
        url = next;
        continue;
      }
      if (r.status === 404 || r.status === 410) return { ok: false, why: "There's no calendar at that address any more. Copy it again from your calendar." };
      if (r.status === 401 || r.status === 403) return { ok: false, why: "That calendar isn't open to this address. Copy the secret or published one, not the one from your browser." };
      if (r.status >= 400) return { ok: false, why: `The calendar answered with an error (${r.status}).` };
      if (Buffer.byteLength(r.body) >= MOST) return { ok: false, why: "This calendar is too big to read." };
      return { ok: true, text: r.body };
    }
    return { ok: false, why: "That address keeps leading somewhere else." };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, why: "That address doesn't lead to a public calendar." };
    return { ok: false, why: signal.aborted ? "The calendar took too long to answer." : "The calendar didn't answer." };
  }
}

let override: ((url: string) => Promise<CalendarAnswer>) | null = null;
export const setCalendarOpenerForTests = (f: typeof override) => {
  override = f;
};
export const fetchCalendar = (url: string) => (override ? override(url) : openCalendar(url));
