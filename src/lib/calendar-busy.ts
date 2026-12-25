import { validZone } from "@/lib/booking-slots";

/**
 * Reads a calendar file (iCalendar, RFC 5545) and answers one question: when is this person busy? No titles, places or
 * guests are kept.
 *
 * Written here instead of using a library because anybody can send a calendar invite, and the usual libraries can be
 * made to search forever by a repeat rule that never matches. This one looks at a limited number of days and stops.
 */

export type Busy = [start: number, end: number];
export type BusyRead = {
  /** The calendar's own name, when it has one. */
  name: string | null;
  /** Milliseconds, in order, without overlaps. */
  busy: Busy[];
  /** Repeating events with a rule we can't follow. They don't block any time. */
  unread: number;
};
export class CalendarProblem extends Error {}

const DAY = 86400_000;
/** Days looked at, over all repeating events together. Years of history in a full calendar stay far below this. */
const MOST_DAYS = 1_000_000;
const MOST_TIMES = 50_000;
/** Separate busy stretches kept. That's over 30 a day for half a year. */
const MOST_KEPT = 6000;

// ---- Lines ----

type Line = { name: string; params: Record<string, string>; value: string };

/** NAME;PARAM="a:b";OTHER=c:value */
function readLine(raw: string): Line | null {
  let quoted = false;
  let colon = -1;
  const cuts: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ";") cuts.push(i);
    else if (!quoted && c === ":") {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const parts: string[] = [];
  let from = 0;
  for (const c of [...cuts, colon]) {
    parts.push(raw.slice(from, c));
    from = c + 1;
  }
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: parts[0].toUpperCase(), params, value: raw.slice(colon + 1) };
}

type Part = { kind: string; lines: Line[]; parts: Part[] };
const KEEP = new Set(["DTSTART", "DTEND", "DURATION", "RRULE", "RDATE", "EXDATE", "RECURRENCE-ID", "UID", "STATUS", "TRANSP", "X-MICROSOFT-CDO-BUSYSTATUS", "ATTENDEE", "TZID", "TZOFFSETTO", "TZOFFSETFROM", "X-WR-CALNAME", "X-WR-TIMEZONE"]);

function readParts(text: string): Part {
  const root: Part = { kind: "", lines: [], parts: [] };
  const open = [root];
  // A long line goes on after a line break and one space.
  for (const raw of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (!raw) continue;
    const top = open[open.length - 1];
    if (/^BEGIN:/i.test(raw)) {
      if (open.length > 8) throw new CalendarProblem("That file isn't a calendar we can read.");
      const p: Part = { kind: raw.slice(6).trim().toUpperCase(), lines: [], parts: [] };
      // Alarms have times of their own that mean nothing here.
      if (p.kind !== "VALARM") top.parts.push(p);
      open.push(p);
    } else if (/^END:/i.test(raw)) {
      if (open.length > 1) open.pop();
    } else if (KEEP.has(raw.slice(0, raw.search(/[;:]|$/)).toUpperCase())) {
      const l = readLine(raw);
      if (l) top.lines.push(l);
    }
  }
  return root;
}
const one = (p: Part, name: string) => p.lines.find((l) => l.name === name);

// ---- Times ----

/** What a clock on the wall shows, as if it were UTC. */
type Wall = { at: number; allDay: boolean; utc: boolean };

function readWall(v: string): Wall | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v.trim());
  if (!m) return null;
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return Number.isFinite(at) ? { at, allDay: !m[4], utc: !!m[7] } : null;
}

/** "PT1H30M", "P1D", "P2W". Null when it isn't one or it's negative. */
function readDuration(v: string): { days: number; ms: number } | null {
  const m = /^\+?P(?:(\d{1,4})W)?(?:(\d{1,5})D)?(?:T(?:(\d{1,5})H)?(?:(\d{1,6})M)?(?:(\d{1,7})S)?)?$/.exec(v.trim());
  return m ? { days: +(m[1] ?? 0) * 7 + +(m[2] ?? 0), ms: (+(m[3] ?? 0) * 3600 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0)) * 1000 } : null;
}

type Zone = (wall: number) => number;
const formats = new Map<string, Intl.DateTimeFormat>();
/** How far ahead of UTC a place is at a moment, in milliseconds. */
function offsetAt(tz: string, at: number): number {
  let f = formats.get(tz);
  if (!f) formats.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(at)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}
function placeZone(tz: string): Zone {
  // Clocks change on the hour or half hour, so everything inside a quarter shares an offset.
  const known = new Map<number, number>();
  const off = (at: number) => {
    const k = Math.floor(at / 900_000);
    let o = known.get(k);
    if (o === undefined) known.set(k, (o = offsetAt(tz, at)));
    return o;
  };
  return (wall) => {
    const first = wall - off(wall);
    return wall - off(first);
  };
}

const offsetOf = (v: string | undefined) => {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(v?.trim() ?? "");
  return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60 + +(m[4] ?? 0)) * 1000 : null;
};
/** A zone the file describes itself. Outlook does this, with names like "Eastern Standard Time". */
function describedZone(p: Part, work: Work): Zone | null {
  // A real zone has a handful of changes, or a few dozen when its history is written out.
  const turns = p.parts.slice(0, 200).flatMap((x) => {
    const start = readWall(one(x, "DTSTART")?.value ?? "");
    const to = offsetOf(one(x, "TZOFFSETTO")?.value);
    const rule = one(x, "RRULE");
    return start && to !== null ? [{ start: start.at, to, rule: rule ? readRule(rule.value) : null }] : [];
  });
  if (!turns.length) return null;
  const years = new Map<number, { at: number; to: number }[]>();
  const during = (y: number) => {
    let list = years.get(y);
    if (!list) {
      // From the year before, because January still runs on what began in November.
      const [a, b] = [Date.UTC(y - 1, 0, 1), Date.UTC(y + 1, 0, 1)];
      list = turns.flatMap((t) => (t.rule ? walk(t.rule, t.start, a, b, work).map((at) => ({ at, to: t.to })) : []).concat(t.start < b ? [{ at: t.start, to: t.to }] : [])).sort((m, n) => m.at - n.at);
      years.set(y, list);
    }
    return list;
  };
  return (wall) => {
    const list = during(new Date(wall).getUTCFullYear());
    let to = list[0]?.to ?? turns[0].to;
    for (const t of list) if (t.at <= wall) to = t.to;
    return wall - to;
  };
}

// ---- Repeats ----

type Rule = { freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY"; every: number; count: number | null; until: Wall | null; months: number[]; monthDays: number[]; yearDays: number[]; days: { n: number; wd: number }[]; pick: number[]; weekStart: number };
const WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Null for a rule we don't follow, like one that repeats within a day. */
function readRule(v: string): Rule | null {
  const r: Record<string, string> = {};
  for (const x of v.trim().toUpperCase().split(";")) {
    const eq = x.indexOf("=");
    if (eq > 0) r[x.slice(0, eq)] = x.slice(eq + 1);
  }
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.FREQ) || r.BYWEEKNO || r.BYHOUR || r.BYMINUTE || r.BYSECOND) return null;
  const nums = (s: string | undefined, max: number) => (s ? s.split(",").map(Number) : []).filter((n) => Number.isInteger(n) && n !== 0 && Math.abs(n) <= max);
  const days = (r.BYDAY ? r.BYDAY.split(",") : []).map((x) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x));
  if (days.some((d) => !d)) return null;
  const until = r.UNTIL ? readWall(r.UNTIL) : null;
  if (r.UNTIL && !until) return null;
  const count = r.COUNT ? Number(r.COUNT) : null;
  if (count !== null && !(Number.isInteger(count) && count > 0)) return null;
  const every = Number(r.INTERVAL ?? 1);
  if (!Number.isInteger(every) || every < 1) return null;
  return { freq: r.FREQ as Rule["freq"], every, count, until, months: nums(r.BYMONTH, 12), monthDays: nums(r.BYMONTHDAY, 31), yearDays: nums(r.BYYEARDAY, 366), days: days.map((d) => ({ n: Number(d![1] ?? 0), wd: WD.indexOf(d![2]) })), pick: nums(r.BYSETPOS, 366), weekStart: Math.max(0, r.WKST ? WD.indexOf(r.WKST) : 1) };
}

/** Counts the work over a whole file, so a strange one stops early instead of holding everything up. */
class Work {
  private days = 0;
  private times = 0;
  day(n = 1) {
    if ((this.days += n) > MOST_DAYS) throw new CalendarProblem("This calendar is too big to read.");
  }
  time() {
    if (++this.times > MOST_TIMES) throw new CalendarProblem("This calendar is too big to read.");
  }
}

const monthLength = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** The nth of its weekday counted from the front, and from the back as a negative number. */
const nth = (n: number, index: number, length: number) => n === 0 || n === Math.floor(index / 7) + 1 || n === -(Math.floor((length - 1 - index) / 7) + 1);

/** Whether a day fits the rule, leaving out BYSETPOS. Days are counted from 1970. */
function fits(r: Rule, start: number, day: number): boolean {
  const [d, s] = [new Date(day * DAY), new Date(start * DAY)];
  const [y, m, dom, wd] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()];
  if (r.months.length && !r.months.includes(m + 1)) return false;
  const len = monthLength(y, m);
  if (r.monthDays.length && !r.monthDays.some((n) => n === dom || n === dom - len - 1)) return false;
  const [yearStart, yearLen] = [Date.UTC(y, 0, 1) / DAY, (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAY];
  if (r.yearDays.length && !r.yearDays.some((n) => n === day - yearStart + 1 || n === day - yearStart - yearLen)) return false;
  if (r.freq === "DAILY") return (day - start) % r.every === 0 && (!r.days.length || r.days.some((x) => x.wd === wd));
  if (r.freq === "WEEKLY") {
    const week = (n: number) => Math.floor((n + 4 - r.weekStart) / 7);
    return (week(day) - week(start)) % r.every === 0 && (r.days.length ? r.days.some((x) => x.wd === wd) : wd === s.getUTCDay());
  }
  const anyDay = r.monthDays.length || r.yearDays.length || r.days.length;
  if (r.freq === "MONTHLY") {
    if (((y - s.getUTCFullYear()) * 12 + m - s.getUTCMonth()) % r.every !== 0) return false;
    if (!anyDay) return dom === s.getUTCDate();
    return !r.days.length || r.days.some((x) => x.wd === wd && nth(x.n, dom - 1, len));
  }
  if ((y - s.getUTCFullYear()) % r.every !== 0) return false;
  if (!anyDay) return dom === s.getUTCDate() && (r.months.length > 0 || m === s.getUTCMonth());
  return !r.days.length || r.days.some((x) => x.wd === wd && (r.months.length ? nth(x.n, dom - 1, len) : nth(x.n, day - yearStart, yearLen)));
}

/** First and last day of the stretch BYSETPOS picks from. */
function stretch(r: Rule, day: number): [number, number] {
  const d = new Date(day * DAY);
  const [y, m] = [d.getUTCFullYear(), d.getUTCMonth()];
  if (r.freq === "MONTHLY") return [Date.UTC(y, m, 1) / DAY, Date.UTC(y, m + 1, 0) / DAY];
  if (r.freq === "YEARLY") return [Date.UTC(y, 0, 1) / DAY, Date.UTC(y, 11, 31) / DAY];
  if (r.freq === "WEEKLY") {
    const first = day - ((d.getUTCDay() - r.weekStart + 7) % 7);
    return [first, first + 6];
  }
  return [day, day];
}

/** Starts of a repeating event between two wall times. Its own first start is added by the caller. */
function walk(r: Rule, start: number, from: number, to: number, work: Work): number[] {
  const first = Math.floor(start / DAY);
  const clock = start - first * DAY;
  const last = Math.floor(Math.min(to, r.until ? r.until.at + DAY : to) / DAY);
  const out: number[] = [];
  let seen = 0;
  let picked = { from: NaN, days: new Set<number>() };
  // A rule that stops after so many times has to be counted from its first day.
  for (let day = r.count ? first : Math.max(first, Math.floor(from / DAY)); day <= last; day++) {
    work.day();
    if (!fits(r, first, day)) continue;
    if (r.pick.length) {
      const [a, b] = stretch(r, day);
      if (picked.from !== a) {
        const all: number[] = [];
        work.day(b - a + 1);
        for (let x = a; x <= b; x++) if (fits(r, first, x)) all.push(x);
        picked = { from: a, days: new Set(r.pick.flatMap((n) => all[n > 0 ? n - 1 : all.length + n] ?? [])) };
      }
      if (!picked.days.has(day)) continue;
    }
    if (r.count && ++seen > r.count) break;
    const at = day * DAY + clock;
    if (at >= from && at < to) out.push(at);
  }
  return out;
}

// ---- The answer ----

export type BusyOptions = { from: Date; to: Date; /** For times without a zone, and whole days. */ timezone: string; /** Whose calendar it is, to leave out what they turned down. */ email?: string | null };

export function readBusy(text: string, o: BusyOptions): BusyRead {
  const file = text.replace(/^\uFEFF/, "").trimStart();
  if (!/^BEGIN:VCALENDAR/i.test(file)) throw new CalendarProblem("That address opens something else, not a calendar.");
  // Half a calendar would make busy times look free.
  if (!/END:VCALENDAR\s*$/i.test(file)) throw new CalendarProblem("Only part of this calendar came through.");
  const work = new Work();
  const cals = readParts(file).parts.filter((p) => p.kind === "VCALENDAR");
  const [from, to] = [o.from.getTime(), o.to.getTime()];
  const spans: Busy[] = [];
  let name: string | null = null;
  let unread = 0;

  for (const cal of cals) {
    name ??= one(cal, "X-WR-CALNAME")?.value.replace(/\\([,;\\])/g, "$1") ?? null;
    const said = one(cal, "X-WR-TIMEZONE")?.value.trim();
    const home = placeZone(validZone(said) ? said : o.timezone);
    const zones = new Map<string, Zone>();
    const zoneOf = (tzid: string | undefined): Zone => {
      if (!tzid) return home;
      let z = zones.get(tzid);
      if (!z) {
        work.day(1000);
        const place = [tzid, tzid.split("/").slice(-2).join("/")].find((x) => validZone(x));
        const own = place ? null : cal.parts.find((p) => p.kind === "VTIMEZONE" && one(p, "TZID")?.value === tzid);
        z = (place ? placeZone(place) : own && describedZone(own, work)) || home;
        zones.set(tzid, z);
      }
      return z;
    };
    const moment = (l: Line, v = l.value) => {
      const w = readWall(v);
      return w && { ...w, real: w.utc ? w.at : (w.allDay ? home : zoneOf(l.params.TZID))(w.at) };
    };

    const events = cal.parts.filter((p) => p.kind === "VEVENT");
    // One time of a repeating event that was moved or changed stands on its own, and its old time no longer counts.
    const changed = new Map<string, Set<number>>();
    for (const e of events) {
      const id = one(e, "RECURRENCE-ID");
      const was = id && moment(id);
      const uid = one(e, "UID")?.value ?? "";
      if (was) (changed.get(uid) ?? changed.set(uid, new Set()).get(uid)!).add(was.real);
    }

    for (const e of events) {
      const uid = one(e, "UID")?.value.trim() ?? "";
      // Meetings and jobs from Squall are counted there already. Counted twice, one couldn't be moved over itself.
      if (/@squall$/i.test(uid)) continue;
      if (/^CANCELL?ED$/i.test(one(e, "STATUS")?.value.trim() ?? "") || /^TRANSPARENT$/i.test(one(e, "TRANSP")?.value.trim() ?? "") || /^FREE$/i.test(one(e, "X-MICROSOFT-CDO-BUSYSTATUS")?.value.trim() ?? "")) continue;
      if (o.email && e.lines.some((l) => l.name === "ATTENDEE" && l.params.PARTSTAT?.toUpperCase() === "DECLINED" && l.value.replace(/^mailto:/i, "").trim().toLowerCase() === o.email!.toLowerCase())) continue;
      const startLine = one(e, "DTSTART");
      const start = startLine && moment(startLine);
      if (!start) continue;
      const zone: Zone = start.utc ? (w) => w : start.allDay ? home : zoneOf(startLine.params.TZID);

      // How long it lasts: whole days follow the calendar, hours follow the clock.
      const endLine = one(e, "DTEND");
      const end = endLine && moment(endLine);
      const lasts = readDuration(one(e, "DURATION")?.value ?? "");
      const days = start.allDay ? Math.max(1, end ? Math.round((end.at - start.at) / DAY) : (lasts?.days ?? 1)) : (end ? 0 : (lasts?.days ?? 0));
      const ms = start.allDay ? 0 : end ? Math.max(0, end.real - start.real) : (lasts?.ms ?? 0);
      if (!days && !ms) continue;
      const long = days * DAY + ms;

      const changedOne = !!one(e, "RECURRENCE-ID");
      const starts = new Set([start.at]);
      const extra = new Set<number>();
      if (!changedOne) {
        for (const l of e.lines) {
          if (l.name === "RDATE") {
            for (const v of l.value.split(",")) {
              work.day();
              const w = moment(l, v.split("/")[0]);
              if (w) extra.add(w.real);
            }
          } else if (l.name === "RRULE") {
            const r = readRule(l.value);
            if (!r) {
              unread++;
              continue;
            }
            // A day more on both sides, because wall clocks and UTC are up to 14 hours apart.
            for (const at of walk(r, start.at, from - long - DAY, to + DAY, work)) {
              if (r.until && (r.until.utc ? zone(at) > r.until.at : r.until.allDay ? Math.floor(at / DAY) * DAY > r.until.at : at > r.until.at)) continue;
              starts.add(at);
            }
          }
        }
      }
      const off = new Set<number>(changedOne ? [] : changed.get(one(e, "UID")?.value ?? "") ?? []);
      const offDays = new Set<number>();
      for (const l of e.lines)
        if (l.name === "EXDATE")
          for (const v of l.value.split(",")) {
            work.day();
            const w = moment(l, v);
            if (w) (w.allDay && !start.allDay ? offDays : off).add(w.allDay && !start.allDay ? w.at : w.real);
          }
      const add = (a: number, b: number) => {
        if (off.has(a) || b <= from || a >= to) return;
        work.time();
        spans.push([Math.max(a, from), Math.min(b, to)]);
      };
      for (const at of starts) {
        if (offDays.has(Math.floor(at / DAY) * DAY)) continue;
        const a = zone(at);
        add(a, (days ? zone(at + days * DAY) : a) + ms);
      }
      for (const a of extra) add(a, a + long);
    }
  }

  spans.sort((a, b) => a[0] - b[0]);
  const busy: Busy[] = [];
  for (const s of spans) {
    const last = busy[busy.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else busy.push([s[0], s[1]]);
  }
  if (busy.length > MOST_KEPT) throw new CalendarProblem("This calendar is too big to read.");
  return { name: name?.trim().slice(0, 80) || null, busy, unread };
}

/** The address a person pasted, or null when it can't be one. Phones hand it out as webcal://. */
export const calendarUrl = (raw: string) => raw.trim().replace(/^webcals?:\/\//i, "https://").replace(/^http:\/\//i, "https://");

/** Google puts the owner's email in the address, which says who turned an invite down. */
export function ownerOf(url: string): string | null {
  const m = /^https:\/\/(?:www|calendar)\.google\.com\/calendar\/ical\/([^/]+)\//i.exec(url);
  if (!m) return null;
  try {
    const who = decodeURIComponent(m[1]);
    return /^[^\s@]+@[^\s@]+$/.test(who) ? who.toLowerCase() : null;
  } catch {
    return null;
  }
}
