/** What another app may call each thing. Compared in lower case, with anything that isn't a letter or number as "_". */
const NAMES = {
  email: ["email", "email_address", "e_mail", "work_email"],
  phone: ["phone", "phone_number", "mobile", "mobile_phone", "cell", "tel", "telephone", "work_phone_number"],
  name: ["name", "full_name", "contact_name", "contact"],
  first: ["first_name", "firstname", "given_name"],
  last: ["last_name", "lastname", "surname", "family_name"],
  company: ["company", "company_name", "business", "business_name", "organization"],
  website: ["website", "site", "url", "website_url", "web_site"],
  city: ["city", "town"],
  region: ["region", "province", "state", "province_state"],
} as const;
type Known = keyof typeof NAMES;
/** Shown to whoever sets the other app up. */
export const APP_FIELDS = ["email", "phone", "name", "company", "website", "city", "region"] as const;

export const fieldKey = (k: string) => k.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Characters the database can't keep: empty ones, and halves of an emoji that was cut. */
const clean = (s: string, max: number) => s.slice(0, max).replace(/[\u0000\p{Cs}]/gu, "").trim();

/** One person out of whatever shape an app sent: names it knows, and the rest as plain lines. */
export function readPerson(raw: unknown): { known: Partial<Record<Known, string>>; rest: { key: string; label: string; value: string }[] } {
  const flat: { label: string; value: string }[] = [];
  const walk = (v: unknown, label: string, deep: number) => {
    if (flat.length >= 60 || v === null || v === undefined) return;
    if (Array.isArray(v)) {
      const words = v.filter((x) => ["string", "number", "boolean"].includes(typeof x)).slice(0, 30).join(", ");
      if (words) flat.push({ label, value: clean(words, 1000) });
      // Zapier and others wrap one person in a list.
      else if (deep < 3 && typeof v[0] === "object") walk(v[0], label, deep + 1);
    } else if (typeof v === "object") {
      if (deep < 3) for (const [k, x] of Object.entries(v)) walk(x, clean(k, 80), deep + 1);
    } else if (String(v).trim()) flat.push({ label, value: clean(String(v).trim(), 1000) });
  };
  walk(raw, "", 0);
  const known: Partial<Record<Known, string>> = {};
  const rest: { key: string; label: string; value: string }[] = [];
  for (const { label, value } of flat) {
    const key = fieldKey(label);
    if (!key || !value) continue;
    const to = (Object.keys(NAMES) as Known[]).find((n) => (NAMES[n] as readonly string[]).includes(key));
    if (to && !known[to]) known[to] = value;
    else rest.push({ key, label, value });
  }
  if (!known.name && (known.first || known.last)) known.name = [known.first, known.last].filter(Boolean).join(" ");
  return { known, rest: rest.slice(0, 30) };
}
