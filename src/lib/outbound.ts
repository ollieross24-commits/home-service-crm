import { TZDate } from "@date-fns/tz";
import { addDays, isWeekend } from "date-fns";
import { normalizePhone } from "./phone";

/** The outbound calling rules, kept pure so they can be tested without a database. */

export const OUTCOMES = ["no_answer", "voicemail", "gatekeeper", "callback", "meeting", "not_interested", "wrong_number", "dnc"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const OUTCOME_INFO: Record<Outcome, { label: string; hint: string; tone: "muted" | "info" | "warning" | "success" | "danger" }> = {
  no_answer: { label: "No answer", hint: "Rang out", tone: "muted" },
  voicemail: { label: "Left voicemail", hint: "Try again in 2 days", tone: "muted" },
  gatekeeper: { label: "Gatekeeper", hint: "Didn't reach the owner", tone: "warning" },
  callback: { label: "Call back", hint: "Pick a time", tone: "info" },
  meeting: { label: "Meeting booked", hint: "Moves to Meeting", tone: "success" },
  not_interested: { label: "Not interested", hint: "Moves to Lost", tone: "danger" },
  wrong_number: { label: "Wrong number", hint: "Moves to Lost", tone: "danger" },
  dnc: { label: "Do not call", hint: "Never offered again", tone: "danger" },
};

/** Talking to a decision-maker. A gatekeeper or a voicemail is a dial, not a connect. */
export const CONNECT_OUTCOMES: readonly Outcome[] = ["callback", "meeting", "not_interested", "dnc"];
export const isConnect = (o: string) => (CONNECT_OUTCOMES as readonly string[]).includes(o);

export const STAGES = ["new", "contacted", "meeting", "proposal", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_INFO: Record<Stage, { label: string; color: string }> = {
  new: { label: "New", color: "#64748b" },
  contacted: { label: "Contacted", color: "#3b82f6" },
  meeting: { label: "Meeting", color: "#8b5cf6" },
  proposal: { label: "Proposal", color: "#f59e0b" },
  won: { label: "Won", color: "#16a34a" },
  lost: { label: "Lost", color: "#94a3b8" },
};
export const isStage = (s: unknown): s is Stage => (STAGES as readonly unknown[]).includes(s);

/** The stages a new pipeline starts with. Won and Lost are how a deal ends, not stages. */
export const DEFAULT_STAGES: { name: string; color: string; probability: number; role: "contacted" | "meeting" | "proposal" }[] = [
  { name: "Interested", color: "#3b82f6", probability: 10, role: "contacted" },
  { name: "Meeting booked", color: "#8b5cf6", probability: 30, role: "meeting" },
  { name: "Proposal sent", color: "#f59e0b", probability: 60, role: "proposal" },
];

/** After this many tries without ever reaching them, the prospect leaves the dialer. */
export const MAX_ATTEMPTS = 6;

/** Skips Saturday and Sunday so a Friday voicemail is followed up on Monday, not Sunday. */
export function addBusinessDays(from: Date, n: number): Date {
  let d = from;
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (!isWeekend(d)) left--;
  }
  return d;
}

export type CallResult = { stage: Stage; lostReason: string | null; dnc: boolean; nextCallAt: Date | null };

/**
 * Where a prospect goes after a call. `attempts` already counts this call. A callback keeps its time; the soft
 * outcomes retry on a cadence and give up after MAX_ATTEMPTS; a definite no ends the chase.
 */
export function afterCall(o: { outcome: Outcome; stage: Stage; attempts: number; now: Date; callbackAt?: Date | null }): CallResult {
  const open = (s: Stage): Stage => (s === "new" ? "contacted" : s);
  const keep = { lostReason: null, dnc: false } as const;
  switch (o.outcome) {
    case "meeting":
      return { ...keep, stage: o.stage === "proposal" || o.stage === "won" ? o.stage : "meeting", nextCallAt: null };
    case "callback":
      return { ...keep, stage: open(o.stage), nextCallAt: o.callbackAt ?? addBusinessDays(o.now, 1) };
    case "not_interested":
      return { stage: "lost", lostReason: "Not interested", dnc: false, nextCallAt: null };
    case "wrong_number":
      return { stage: "lost", lostReason: "Wrong number", dnc: false, nextCallAt: null };
    case "dnc":
      return { stage: "lost", lostReason: "Asked not to be called", dnc: true, nextCallAt: null };
    default: {
      // Once they're in a meeting or later, a missed call shouldn't drag them back or give up on them.
      const late = o.stage === "meeting" || o.stage === "proposal";
      if (!late && o.attempts >= MAX_ATTEMPTS) return { stage: "lost", lostReason: `No answer after ${MAX_ATTEMPTS} tries`, dnc: false, nextCallAt: null };
      const days = o.outcome === "voicemail" ? 2 : 1;
      return { ...keep, stage: open(o.stage), nextCallAt: addBusinessDays(o.now, days) };
    }
  }
}

/** Weekday office hours in the prospect's own clock. No zone known means we can't tell, so it's allowed. */
export function inCallingWindow(tz: string | null | undefined, now: Date, from = 9, to = 17): boolean {
  if (!tz) return true;
  try {
    const t = new TZDate(now.getTime(), tz);
    return !isWeekend(t) && t.getHours() >= from && t.getHours() < to;
  } catch {
    return true;
  }
}

export function localHour(tz: string | null | undefined, now: Date): number | null {
  if (!tz) return null;
  try {
    return new TZDate(now.getTime(), tz).getHours();
  } catch {
    return null;
  }
}

export function localTimeLabel(tz: string | null | undefined, now: Date): string | null {
  if (!tz) return null;
  try {
    return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", weekday: "short", timeZone: tz }).format(now);
  } catch {
    return null;
  }
}

/** Fills {{first_name}}, {{company}}, {{city}}, {{my_name}} and {{my_company}} in a script. Unknown names stay as typed. */
export function fillScript(body: string, v: Record<string, string | null | undefined>): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => {
    const val = v[k.toLowerCase()];
    return val ? val : m;
  });
}

export const SCRIPT_VARIABLES = ["first_name", "company", "city", "my_name", "my_company"] as const;

export const firstNameOf = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] ?? "";

/** Timezone guess from a Canadian province or US state, so imported lists get local times without a column for it. */
const REGION_TZ: Record<string, string> = {
  NL: "America/St_Johns", NS: "America/Halifax", NB: "America/Moncton", PE: "America/Halifax", PEI: "America/Halifax",
  QC: "America/Toronto", ON: "America/Toronto", MB: "America/Winnipeg", SK: "America/Regina", AB: "America/Edmonton",
  BC: "America/Vancouver", YT: "America/Whitehorse", NT: "America/Yellowknife", NU: "America/Iqaluit",
  ME: "America/New_York", NH: "America/New_York", VT: "America/New_York", MA: "America/New_York", RI: "America/New_York", CT: "America/New_York",
  NY: "America/New_York", NJ: "America/New_York", PA: "America/New_York", DE: "America/New_York", MD: "America/New_York", DC: "America/New_York",
  VA: "America/New_York", WV: "America/New_York", NC: "America/New_York", SC: "America/New_York", GA: "America/New_York", FL: "America/New_York",
  OH: "America/New_York", MI: "America/Detroit", IN: "America/Indiana/Indianapolis", KY: "America/New_York",
  TN: "America/Chicago", AL: "America/Chicago", MS: "America/Chicago", AR: "America/Chicago", LA: "America/Chicago", MO: "America/Chicago",
  IL: "America/Chicago", WI: "America/Chicago", MN: "America/Chicago", IA: "America/Chicago", OK: "America/Chicago", KS: "America/Chicago",
  NE: "America/Chicago", SD: "America/Chicago", ND: "America/Chicago", TX: "America/Chicago",
  MT: "America/Denver", WY: "America/Denver", CO: "America/Denver", NM: "America/Denver", UT: "America/Denver", ID: "America/Boise", AZ: "America/Phoenix",
  CA: "America/Los_Angeles", NV: "America/Los_Angeles", OR: "America/Los_Angeles", WA: "America/Los_Angeles", AK: "America/Anchorage", HI: "Pacific/Honolulu",
};
export const timezoneForRegion = (region: string | null | undefined) => (region ? REGION_TZ[region.trim().toUpperCase()] ?? null : null);

// ---- CSV import ----

export type ImportRow = { company: string; contactName: string | null; title: string | null; phone: string | null; email: string | null; website: string | null; city: string | null; region: string | null; niche: string | null };

const HEADERS: Record<keyof ImportRow, string[]> = {
  company: ["company", "company name", "business", "business name", "name", "organization"],
  contactName: ["contact", "contact name", "owner", "owner name", "decision maker", "full name", "person"],
  title: ["title", "job title", "role", "position"],
  phone: ["phone", "phone number", "mobile", "tel", "telephone", "cell"],
  email: ["email", "email address", "e-mail"],
  website: ["website", "url", "site", "web"],
  city: ["city", "town"],
  region: ["state", "province", "region", "prov", "st"],
  niche: ["niche", "industry", "category", "type"],
};

/** Reads a CSV (header row first) into prospects. Rows with no company name are reported, not guessed at. */
export function readProspectRows(table: string[][]): { rows: ImportRow[]; skipped: number; missing: string | null } {
  if (!table.length) return { rows: [], skipped: 0, missing: "The file is empty." };
  const head = table[0].map((h) => h.trim().toLowerCase());
  const col = {} as Record<keyof ImportRow, number>;
  for (const k of Object.keys(HEADERS) as (keyof ImportRow)[]) col[k] = head.findIndex((h) => HEADERS[k].includes(h));
  if (col.company < 0) return { rows: [], skipped: 0, missing: "Add a header row with a Company (or Business name) column." };
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const r of table.slice(1)) {
    if (!r.some((c) => c.trim())) continue;
    const get = (k: keyof ImportRow) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() || null : null);
    const company = get("company");
    if (!company) {
      skipped++;
      continue;
    }
    rows.push({ company, contactName: get("contactName"), title: get("title"), phone: get("phone"), email: get("email"), website: get("website"), city: get("city"), region: get("region"), niche: get("niche") });
  }
  return { rows, skipped, missing: null };
}

export const phoneKey = (p: string | null | undefined) => normalizePhone(p);

// ---- Stats ----

export type CallLite = { outcome: string; localHour: number | null };

export function callStats(calls: CallLite[]) {
  const dials = calls.length;
  const connects = calls.filter((c) => isConnect(c.outcome)).length;
  const meetings = calls.filter((c) => c.outcome === "meeting").length;
  return {
    dials,
    connects,
    meetings,
    connectRate: dials ? connects / dials : 0,
    /** Meetings booked per 100 dials: the number cold callers actually manage. */
    per100: dials ? (meetings / dials) * 100 : 0,
  };
}

/** The local hour with the best connect rate among hours that had at least `min` dials. */
export function bestHour(calls: CallLite[], min = 5): { hour: number; rate: number; dials: number } | null {
  const by = new Map<number, { d: number; c: number }>();
  for (const c of calls) {
    if (c.localHour === null) continue;
    const e = by.get(c.localHour) ?? { d: 0, c: 0 };
    e.d++;
    if (isConnect(c.outcome)) e.c++;
    by.set(c.localHour, e);
  }
  let best: { hour: number; rate: number; dials: number } | null = null;
  for (const [hour, e] of by) {
    if (e.d < min) continue;
    const rate = e.c / e.d;
    if (!best || rate > best.rate || (rate === best.rate && e.d > best.dials)) best = { hour, rate, dials: e.d };
  }
  return best;
}

export const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

/** Starter scripts the first time someone opens the page, so the dialer is never empty. */
export const STARTER_SCRIPTS: { kind: "opener" | "voicemail" | "objection" | "email"; title: string; body: string }[] = [
  { kind: "opener", title: "Cold call opener", body: "Hi {{first_name}}, it's {{my_name}} with {{my_company}}. I know I'm calling out of the blue, got 30 seconds to tell you why? ... We help {{company}}-type businesses answer every call and book jobs automatically, so you stop losing work when you're busy. Worth a quick 15-minute look this week?" },
  { kind: "voicemail", title: "Voicemail", body: "Hi {{first_name}}, {{my_name}} with {{my_company}}. I help businesses like {{company}} catch every missed call and turn it into a booked job. I'll try you again later this week, or you can call me back at this number." },
  { kind: "objection", title: "\"We already have someone\"", body: "Totally fair. Most of our clients did too. I'm not asking you to switch, just a 15-minute look to see if we'd catch jobs they're missing. If not, no harm done." },
  { kind: "objection", title: "\"Send me an email\"", body: "Happy to. So I send you something useful, what's the one thing that would make this worth your time: more booked jobs, or fewer missed calls? ... Great. I'll send that and call you Thursday to see if it landed." },
  { kind: "objection", title: "\"Not interested\"", body: "Understood, I won't take your time. Just so I don't call again for the wrong reason: is it timing, or is it not something you'd ever want?" },
  { kind: "objection", title: "\"How much is it?\"", body: "Depends on volume, but most clients pay less than one booked job a month. That's why I want 15 minutes: to see if it even makes sense for {{company}} before talking numbers." },
];


// ---- Forecast ----

/** Open deals added up by the month they should close, each weighted by its stage's chance of being won. */
export function forecastByMonth(deals: { stageId: string; monthlyCents: number; setupFeeCents: number; expectedClose: string | null }[], stages: { id: string; probability: number }[], today: string) {
  const chance = new Map(stages.map((s) => [s.id, s.probability / 100]));
  const by = new Map<string, { count: number; monthly: number; setup: number }>();
  for (const d of deals) {
    const key = !d.expectedClose ? "none" : d.expectedClose < today ? "late" : d.expectedClose.slice(0, 7);
    const e = by.get(key) ?? { count: 0, monthly: 0, setup: 0 };
    const p = chance.get(d.stageId) ?? 0;
    e.count++;
    e.monthly += d.monthlyCents * p;
    e.setup += d.setupFeeCents * p;
    by.set(key, e);
  }
  const rank = (k: string) => (k === "late" ? "0" : k === "none" ? "z" : k);
  const label = (k: string) => (k === "late" ? "Past the date" : k === "none" ? "No date set" : new Intl.DateTimeFormat("en", { month: "long", year: k.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric", timeZone: "UTC" }).format(new Date(`${k}-15T00:00:00Z`)));
  return [...by.entries()].sort(([a], [b]) => rank(a).localeCompare(rank(b))).map(([key, e]) => ({ key, label: label(key), count: e.count, monthly: Math.round(e.monthly), setup: Math.round(e.setup) }));
}
