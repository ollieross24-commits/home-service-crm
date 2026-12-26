import { CHANGE_KINDS, type ChangeKind, type PlannedChange } from "./forecast";

/**
 * What the AI expects of the coming year, as assumptions: how busy each month usually is, and changes the owner
 * mentioned. The amounts always come from the forecast's own arithmetic, so the AI never writes a dollar figure into
 * the chart.
 */

export const PACES = ["closed", "slow", "normal", "busy", "peak"] as const;
export type Pace = (typeof PACES)[number];
const FACTOR: Record<Pace, number> = { closed: 0, slow: 0.6, normal: 1, busy: 1.3, peak: 1.6 };

/** A change with the owner's own words behind it. */
export type OutlookChange = PlannedChange & { qty: number; said: string };
export type StoredOutlook = {
  at: string;
  /** January to December. */
  paces: Pace[];
  changes: OutlookChange[];
  /** What a normal month brings in, from what the owner said. Only used until there's enough history. */
  start: { jobs: number; avgCents: number } | null;
  /** What the numbers mean, in words. */
  summary: string;
  steps: string[];
  /** Things worth knowing that the AI had to go without. */
  missing: string[];
};

/** Twelve factors that average 1 over the open months. */
export function seasonFactors(paces: Pace[]): number[] | undefined {
  if (paces.length !== 12 || paces.every((p) => p === "normal" || p === "closed")) return undefined;
  const f = paces.map((p) => FACTOR[p] || 1);
  const open = f.filter((_, i) => paces[i] !== "closed");
  const avg = open.reduce((a, b) => a + b, 0) / open.length;
  return f.map((x, i) => (paces[i] === "closed" ? 1 : x / avg));
}
export const closedIn = (paces: Pace[]) => paces.flatMap((p, i) => (p === "closed" ? [i + 1] : []));

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const LIMIT: Record<ChangeKind, number> = { tech: 12, rep: 100, truck: 60, price: 40, other: 200_000 };

type Raw = { paces?: unknown; changes?: unknown; jobsPerMonth?: unknown; averageJob?: unknown };

const NUMS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** Whether the owner really wrote this number, as digits or as a word. */
function said(n: number, words: string) {
  const digits = new Set((words.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => Number(x.replace(/,/g, ""))));
  return digits.has(n) || (Number.isInteger(n) && n <= 12 && new RegExp(`\\b${NUMS[n]}\\b`, "i").test(words));
}

/** Goes through what the AI made of it and keeps only what the owner's own words back up. */
export function checkedOutlook(raw: Raw, words: string, months: string[]): Pick<StoredOutlook, "paces" | "changes" | "start"> {
  const mayClose = /\bclos|\bshut|don'?t work|off season|off for the (?:winter|summer)|seasonal/i.test(words);
  const list = Array.isArray(raw.paces) ? raw.paces : [];
  const paces = Array.from({ length: 12 }, (_, i): Pace => {
    const p = String(list[i] ?? "normal").toLowerCase() as Pace;
    if (!PACES.includes(p)) return "normal";
    return p === "closed" && !mayClose ? "slow" : p;
  });
  // A business that's closed all year isn't one.
  const open = paces.filter((p) => p !== "closed").length;
  const changes = (Array.isArray(raw.changes) ? raw.changes : []).slice(0, 12).flatMap((c: Record<string, unknown>, i): OutlookChange[] => {
    const kind = CHANGE_KINDS.find((k) => k.kind === c?.kind);
    const quote = String(c?.said ?? "").trim().slice(0, 200);
    const month = String(c?.month ?? "");
    if (!kind || norm(quote).length < 6 || !` ${norm(words)} `.includes(` ${norm(quote)} `) || !months.includes(month)) return [];
    const given = Number(c.qty);
    // The amount has to be the owner's too. Without one, the usual amount for that kind is a fair start, except for money.
    const theirs = Number.isFinite(given) && given > 0 && said(given, words);
    if (!theirs && kind.kind === "other") return [];
    const qty = Math.min(LIMIT[kind.kind], theirs ? given : kind.qty);
    return [{ id: `ai${i}`, month, kind: kind.kind, label: String(c.label ?? kind.name).trim().slice(0, 80) || kind.name, effect: kind.kind === "price" ? qty / 100 : 0, qty, said: quote }];
  });
  const jobs = Number(raw.jobsPerMonth);
  const avg = Number(raw.averageJob);
  const start = jobs > 0 && jobs <= 2000 && avg >= 10 && avg <= 100_000 && said(jobs, words) && said(avg, words) ? { jobs, avgCents: Math.round(avg * 100) } : null;
  return { paces: open >= 2 ? paces : paces.map(() => "normal" as Pace), changes, start };
}

/** Changes the owner hasn't put in their own plan yet. The same kind in the same month counts as the same change. */
export const notPlanned = <T extends PlannedChange>(changes: T[], plan: Pick<PlannedChange, "month" | "kind">[]) => changes.filter((c) => !plan.some((p) => p.month === c.month && p.kind === c.kind));
