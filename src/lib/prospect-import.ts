import { parseDate } from "./crm-import";
import { normalizePhone } from "./phone";

/** Reading somebody else's contact list: which column means what, and one row of it as a prospect. No database here. */

export const TARGETS = [
  { key: "company", label: "Business name", max: 160, heads: ["company", "company name", "business", "business name", "organization", "organisation", "organization name", "account", "account name"] },
  { key: "contactName", label: "Person's full name", max: 120, heads: ["contact", "contact name", "full name", "owner", "owner name", "decision maker", "person"] },
  { key: "firstName", label: "First name", max: 60, heads: ["first name", "firstname", "first", "given name"] },
  { key: "lastName", label: "Last name", max: 60, heads: ["last name", "lastname", "last", "surname", "family name"] },
  { key: "title", label: "What they do there", max: 120, heads: ["title", "job title", "role", "position"] },
  { key: "phone", label: "Phone", max: 60, heads: ["phone", "phone number", "mobile", "mobile phone", "cell", "cell phone", "tel", "telephone", "work phone", "business phone", "primary phone"] },
  { key: "email", label: "Email", max: 200, heads: ["email", "email address", "e mail", "work email", "primary email"] },
  { key: "website", label: "Website", max: 200, heads: ["website", "url", "site", "web", "company website", "domain"] },
  { key: "city", label: "City", max: 100, heads: ["city", "town"] },
  { key: "region", label: "State or province", max: 40, heads: ["state", "province", "region", "prov", "st", "state or province", "state province"] },
  { key: "niche", label: "Niche", max: 80, heads: ["niche", "industry", "category", "type", "business type"] },
  { key: "source", label: "Source", max: 80, heads: ["source", "lead source", "contact source"] },
  { key: "notes", label: "Notes", max: 4000, heads: ["notes", "note", "comments", "comment", "description"] },
  { key: "tags", label: "Tags", max: 2000, heads: ["tags", "tag", "labels"] },
  { key: "dnc", label: "Do not call (yes or no)", max: 40, heads: ["do not call", "dnc"] },
  { key: "noEmail", label: "Do not email (yes or no)", max: 40, heads: ["do not email", "unsubscribed", "email opt out", "email dnd"] },
  { key: "noText", label: "Do not text (yes or no)", max: 40, heads: ["do not text", "sms opt out", "text opt out", "sms dnd"] },
] as const;
export type TargetKey = (typeof TARGETS)[number]["key"];
/** Where a column goes. "field:key" is one of the business's own fields, "new:Label" makes one, "" leaves the column out. */
export type Target = TargetKey | `field:${string}` | `new:${string}` | "";
export type ImportField = { key: string; label: string; type: string; options: string[] };

export const MAX_ROWS = 50_000;
export const MAX_COLUMNS = 100;
/** Longer than any field takes. The rest of a cell isn't sent. */
export const MAX_CELL = 5000;
/** More than one column can go here, and all of them are kept. */
const MANY = new Set<string>(["notes", "tags"]);

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A first guess from the header row. Nothing is used twice, and what isn't recognized is left out until somebody says. */
export function guessTargets(head: string[], fields: ImportField[]): Target[] {
  const used = new Set<string>();
  const out: Target[] = head.map((h) => {
    const name = plain(h);
    if (!name) return "";
    const own = fields.find((f) => plain(f.label) === name);
    const t: Target = own ? `field:${own.key}` : ((TARGETS.find((x) => (x.heads as readonly string[]).includes(name))?.key ?? "") as Target);
    if (!t || (used.has(t) && !MANY.has(t))) return "";
    used.add(t);
    return t;
  });
  // "Name" is the business in a list of businesses, and the person where the business has its own column.
  const at = head.findIndex((h, i) => !out[i] && plain(h) === "name");
  if (at >= 0) out[at] = !used.has("company") ? "company" : !["contactName", "firstName", "lastName"].some((k) => used.has(k)) ? "contactName" : "";
  return out;
}

/** Why these columns can't be used, or null. */
export function targetProblem(targets: Target[]): string | null {
  const seen = new Set<string>();
  for (const t of targets) {
    if (!t || MANY.has(t)) continue;
    if (seen.has(t)) return `Two columns go to ${labelOf(t)}. Leave one of them out.`;
    seen.add(t);
  }
  if (!["company", "contactName", "firstName", "lastName"].some((k) => seen.has(k))) return "Pick the column with the business name, or the person's name.";
  return null;
}
const labelOf = (t: Target) => TARGETS.find((x) => x.key === t)?.label ?? (t.startsWith("new:") ? `a new field called ${t.slice(4)}` : "the same field");

export type ImportRow = {
  company: string | null;
  contactName: string | null;
  title: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  city: string | null;
  region: string | null;
  niche: string | null;
  source: string | null;
  notes: string | null;
  tags: string[];
  dnc: boolean;
  noEmail: boolean;
  noText: boolean;
  custom: Record<string, unknown>;
  /** Labels of what was in the row but couldn't be used. */
  bad: ("phone" | "email" | "field")[];
};

const YES = /^(yes|y|true|1|x|on|dnd|dnc|stop|stopped|unsubscribed|opted[ -]?out|do not (call|email|text|contact))$/i;
const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

/** A North American number, or null. Half a number, an extension glued on or another country's isn't guessed at. */
export function readPhone(s: string): string | null {
  for (const part of s.split(/[/;,|]|\bor\b/i)) {
    const digits = part.replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, "").replace(/\D/g, "");
    if (digits.length === 10 || (digits.length === 11 && digits[0] === "1")) return normalizePhone(digits);
  }
  return null;
}

/** A day that exists. Month first, as spreadsheets here write it, unless that can't be a month. */
function readDate(s: string): string | null {
  const real = (d: string | null) => (d && new Date(`${d}T00:00:00Z`).toString() !== "Invalid Date" && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d) ? d : null);
  return real(parseDate(s)) ?? real(parseDate(s.replace(/^(\d{1,2})\/(\d{1,2})\//, "$2/$1/")));
}

/** What's in the file as a value of one of their own fields, or undefined when it doesn't fit. */
export function readField(f: ImportField, s: string): unknown {
  if (f.type === "checkbox") return YES.test(s) ? true : /^(no|n|false|0|off)$/i.test(s) ? false : undefined;
  if (f.type === "number") {
    const n = Number(s.replace(/[$,\s]/g, ""));
    return s.trim() && Number.isFinite(n) ? n : undefined;
  }
  if (f.type === "date") return readDate(s) ?? undefined;
  if (f.type === "select") return f.options.find((o) => o.toLowerCase() === s.toLowerCase());
  return s.slice(0, 1000);
}

export function readImportRow(targets: Target[], cells: string[], fields: ImportField[]): ImportRow {
  const got: Partial<Record<TargetKey, string[]>> = {};
  const custom: Record<string, unknown> = {};
  const bad: ImportRow["bad"] = [];
  targets.forEach((t, i) => {
    // Only notes and tags are long. Anything else is cut before it's searched for a number or an address.
    const s = (cells[i] ?? "").replace(/\u0000/g, "").trim().slice(0, MANY.has(t) ? MAX_CELL : 1000);
    if (!t || !s) return;
    if (t.startsWith("field:")) {
      const f = fields.find((x) => `field:${x.key}` === t);
      const v = f && readField(f, s);
      if (f && v !== undefined) custom[f.key] = v;
      else bad.push("field");
    } else (got[t as TargetKey] ??= []).push(s);
  });
  const get = (k: TargetKey) => got[k]?.join("\n").slice(0, TARGETS.find((t) => t.key === k)!.max).trim() || null;
  const phone = got.phone ? readPhone(got.phone[0]) : null;
  if (got.phone && !phone) bad.push("phone");
  const email = got.email?.[0].match(EMAIL)?.[0].toLowerCase().slice(0, 200) ?? null;
  if (got.email && !email) bad.push("email");
  const yes = (k: TargetKey) => YES.test(got[k]?.[0] ?? "");
  return {
    company: get("company"),
    contactName: get("contactName") ?? ([get("firstName"), get("lastName")].filter(Boolean).join(" ") || null),
    title: get("title"),
    phone,
    email,
    website: get("website"),
    city: get("city"),
    region: get("region"),
    niche: get("niche"),
    source: get("source"),
    notes: get("notes"),
    tags: [...new Set((get("tags") ?? "").split(/[,;|\n]/).map((t) => t.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))].slice(0, 50),
    dnc: yes("dnc"),
    noEmail: yes("noEmail"),
    noText: yes("noText"),
    custom,
    bad,
  };
}

/** How many business names are on more than one row. */
export function repeatedCompanies(targets: Target[], rows: string[][]): number {
  const i = targets.indexOf("company");
  if (i < 0) return 0;
  const n = new Map<string, number>();
  for (const r of rows) {
    const c = (r[i] ?? "").trim().toLowerCase();
    if (c) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n.values()].filter((x) => x > 1).length;
}

/** Rows in batches a single request can carry: a list with long notes would be too big otherwise. */
export function batches(rows: string[][], most = 500, bytes = 400_000): string[][][] {
  const out: string[][][] = [];
  let now: string[][] = [];
  let size = 0;
  for (const r of rows) {
    const n = r.reduce((sum, c) => sum + c.length * 2 + 4, 0);
    if (now.length && (now.length >= most || size + n > bytes)) {
      out.push(now);
      now = [];
      size = 0;
    }
    now.push(r);
    size += n;
  }
  if (now.length) out.push(now);
  return out;
}

/** How an import went. `rows` were read; "phone", "email" and "field" count what was in the file but couldn't be used. */
export type ImportCounts = { rows: number; added: number; people: number; filled: number; already: number; unnamed: number; stops: number; phone: number; email: number; field: number };

const some = (n: number, one: string, many: string) => (n ? `${n.toLocaleString("en-CA")} ${n === 1 ? one : many}` : null);
export const importSummary = (c: ImportCounts): string[] =>
  [
    some(c.added, "prospect added", "prospects added") ?? "No new prospects",
    some(c.people, "more person added to them", "more people added to them"),
    some(c.filled, "already on file, blanks filled in", "already on file, blanks filled in"),
    some(c.already, "already on file, left alone", "already on file, left alone"),
    some(c.stops, "marked do not call, email or text", "marked do not call, email or text"),
    some(c.unnamed, "row had no name and was skipped", "rows had no name and were skipped"),
  ].flatMap((x) => x ?? []);
export const importProblems = (c: ImportCounts): string[] =>
  [
    some(c.phone, "phone number wasn't a 10-digit one", "phone numbers weren't 10-digit ones"),
    some(c.email, "email address didn't look right", "email addresses didn't look right"),
    some(c.field, "answer didn't fit its field", "answers didn't fit their field"),
  ].flatMap((x) => x ?? []);
