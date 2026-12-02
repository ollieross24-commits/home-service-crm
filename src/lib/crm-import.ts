// Reads another CRM's export (a zip of CSVs, or loose CSVs) into one shape we can import.
// Pure and browser-safe: the import page runs it to show a preview before anything is saved,
// and the server runs the same checks again on what it receives.
import { parseCsv } from "./csv";

export type ImportAddress = {
  line1: string;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
};

export type ImportCustomer = {
  ref: string;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  tags: string[];
  address: ImportAddress | null;
};

/** Who a job, invoice or pin belongs to: an id from the same export, or enough to match or create them. */
export type CustomerLink = {
  ref: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
};

export type ImportJob = {
  ref: string;
  customer: CustomerLink;
  date: string | null;
  time: string | null;
  services: string[];
  priceCents: number;
  completed: boolean;
  address: string | null;
  notes: string | null;
};

export type ImportInvoice = {
  ref: string;
  customer: CustomerLink;
  number: string | null;
  date: string | null;
  dueDate: string | null;
  amountCents: number;
  paid: boolean;
};

export type ImportExpense = {
  ref: string;
  vendor: string;
  amountCents: number;
  date: string | null;
  category: string;
  notes: string | null;
};

export type ImportPin = {
  ref: string;
  lat: number;
  lng: number;
  status: PinStatus;
  name: string | null;
  address: string | null;
  customerRef: string | null;
};

export type ImportPerson = { name: string; role: string | null; email: string | null; phone: string | null };

export type PinStatus = "not_home" | "come_back" | "not_interested" | "interested" | "quoted" | "sold" | "do_not_knock";

export type ImportKind = "customers" | "jobs" | "invoices" | "expenses" | "pins" | "people";

export type ImportBundle = {
  source: string;
  customers: ImportCustomer[];
  jobs: ImportJob[];
  invoices: ImportInvoice[];
  expenses: ImportExpense[];
  pins: ImportPin[];
  people: ImportPerson[];
  /** Files we read and what we took them to be. */
  files: { name: string; kind: ImportKind | null; rows: number }[];
  /** Rows we couldn't use, with the reason, so nothing goes missing quietly. */
  skipped: { file: string; row: number; reason: string }[];
};

// ---------- small parsers ----------

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function parseMoney(v: string | undefined | null): number | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-");
  const n = Number(s.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) * (neg ? -1 : 1);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Dates as YYYY-MM-DD. Reads ISO, 2026-01-05, 01/05/2026 (month first) and "Jan 5, 2026". */
export function parseDate(v: string | undefined | null): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return `${y}-${pad(+m[1])}-${pad(+m[2])}`;
  }
  m = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS.includes(m[1].toLowerCase())) return `${m[3]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(+m[2])}`;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/** Times as HH:MM (24h). Reads 14:30, 14:30:00 and 2:30 PM; also the time inside an ISO timestamp. */
export function parseTime(v: string | undefined | null): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  const iso = s.match(/T(\d{2}):(\d{2})/);
  if (iso) return `${iso[1]}:${iso[2]}`;
  const m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/);
  if (!m) return null;
  let h = +m[1];
  if (m[3]) {
    const pm = m[3].toLowerCase() === "pm";
    if (h === 12) h = pm ? 12 : 0;
    else if (pm) h += 12;
  }
  if (h > 23 || +m[2] > 59) return null;
  return `${pad(h)}:${m[2]}`;
}

function parseNum(v: string | undefined | null): number | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const TRUE = new Set(["true", "yes", "y", "1", "completed", "complete", "done", "closed", "finished", "paid", "archived"]);
const isTrue = (v: string | undefined | null) => TRUE.has((v ?? "").trim().toLowerCase());

function clean(v: string | undefined | null, max = 500): string | null {
  const s = (v ?? "").trim();
  if (!s || /^(n\/?a|none|null|undefined|-)$/i.test(s)) return null;
  return s.slice(0, max);
}

const COUNTRY: Record<string, string> = { canada: "CA", ca: "CA", "united states": "US", "united states of america": "US", usa: "US", us: "US" };
const CA_POSTAL = /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i;
const US_ZIP = /^\d{5}(-\d{4})?$/;

/** "12 Main St, Charlottetown, PE C1A 1A1, Canada" → parts. Anything it can't split stays whole in line1. */
export function parseAddress(full: string | null, lat?: number | null, lng?: number | null): ImportAddress | null {
  const s = clean(full, 300);
  if (!s) return null;
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
  let country: string | null = null;
  if (parts.length > 1 && COUNTRY[parts[parts.length - 1].toLowerCase()]) country = COUNTRY[parts.pop()!.toLowerCase()];
  let province: string | null = null;
  let postalCode: string | null = null;
  // "PE C1A 1A1" / "NY 10001" / "PE" / "C1A 1A1"
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    const m = last.match(/^([A-Za-z]{2})(?:\s+(.+))?$/);
    if (m && (!m[2] || CA_POSTAL.test(m[2]) || US_ZIP.test(m[2]))) {
      province = m[1].toUpperCase();
      postalCode = m[2]?.toUpperCase() ?? null;
      parts.pop();
    } else if (CA_POSTAL.test(last) || US_ZIP.test(last)) {
      postalCode = last.toUpperCase();
      parts.pop();
    }
  }
  if (!country && postalCode) country = CA_POSTAL.test(postalCode) ? "CA" : "US";
  const city = parts.length > 1 ? parts.pop()! : null;
  const line1 = parts.join(", ") || s;
  return { line1: line1.slice(0, 200), city: city?.slice(0, 80) ?? null, province, postalCode, country, lat: lat ?? null, lng: lng ?? null };
}

function splitName(full: string | null): { first: string | null; last: string | null } {
  if (!full) return { first: null, last: null };
  const p = full.trim().split(/\s+/);
  return { first: p[0] ?? null, last: p.length > 1 ? p.slice(1).join(" ") : null };
}

/** service_type can be plain text, "a, b" or a JSON array like ["Window Cleaning"]. */
function parseServices(v: string | null): string[] {
  if (!v) return [];
  const s = v.trim();
  if (s.startsWith("[")) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) return arr.map((x) => String(typeof x === "object" && x ? ((x as { name?: string }).name ?? "") : x).trim()).filter(Boolean);
    } catch {
      /* fall through */
    }
  }
  return s.split(/[;|]|,(?=\s*[A-Z])/).map((x) => x.trim()).filter(Boolean);
}

const PIN_STATUS: Record<string, PinStatus> = {
  nothome: "not_home",
  noanswer: "not_home",
  away: "not_home",
  revisit: "come_back",
  comeback: "come_back",
  callback: "come_back",
  followup: "come_back",
  x: "not_interested",
  no: "not_interested",
  notinterested: "not_interested",
  notqualified: "not_interested",
  interested: "interested",
  lead: "interested",
  quoted: "quoted",
  estimate: "quoted",
  check: "sold",
  sold: "sold",
  sale: "sold",
  customer: "sold",
  closed: "sold",
  donotknock: "do_not_knock",
  dnk: "do_not_knock",
  nosoliciting: "do_not_knock",
};
export const pinStatusOf = (v: string | null): PinStatus => PIN_STATUS[norm(v ?? "")] ?? "not_home";

// ---------- column matching ----------

/** Header names other CRMs use for the same thing, compared without case, spaces or punctuation. */
const ALIASES = {
  id: ["id", "uuid", "recordid"],
  customerId: ["customerid", "clientid", "contactid", "accountid"],
  customerName: ["customer", "client", "clientname", "customername", "contactname", "contact"],
  customerFirst: ["customerfirstname", "clientfirstname"],
  customerLast: ["customerlastname", "clientlastname"],
  customerEmail: ["customeremail", "clientemail", "contactemail"],
  customerPhone: ["customerphone", "clientphone", "contactphone"],
  customerAddress: ["customeraddress", "clientaddress"],
  first: ["firstname", "first", "givenname", "fname"],
  last: ["lastname", "last", "surname", "familyname", "lname"],
  name: ["name", "fullname", "displayname", "clientname", "customername", "contactname"],
  company: ["company", "companyname", "business", "businessname", "organization"],
  email: ["email", "emailaddress", "email1", "primaryemail", "emails", "clientemail", "customeremail"],
  phone: ["phone", "phonenumber", "mobile", "mobilephone", "cell", "cellphone", "primaryphone", "mainphone", "phone1", "phones", "clientphone", "customerphone"],
  address: ["address", "fulladdress", "serviceaddress", "propertyaddress", "billingaddress", "location", "streetaddress"],
  street: ["street", "street1", "address1", "addressline1", "line1", "servicestreet", "billingstreet", "propertystreet"],
  street2: ["street2", "address2", "addressline2", "line2"],
  city: ["city", "town", "servicecity", "billingcity", "propertycity"],
  province: ["province", "state", "region", "provincestate", "stateprovince", "serviceprovince", "servicestate", "billingstate", "billingprovince"],
  postal: ["postalcode", "postcode", "zip", "zipcode", "postal", "servicezip", "billingzip", "billingpostalcode"],
  country: ["country", "countrycode"],
  lat: ["lat", "latitude"],
  lng: ["lng", "lon", "long", "longitude"],
  notes: ["notes", "note", "comments", "description", "memo", "details"],
  tags: ["tags", "labels", "serviceplan", "plan", "segment"],
  date: ["date", "scheduleddate", "startdate", "visitdate", "startat", "scheduledfor", "jobdate", "scheduledstart", "start", "appointmentdate"],
  time: ["time", "starttime", "scheduledtime", "appointmenttime"],
  services: ["servicetype", "service", "services", "jobtitle", "title", "lineitems", "items", "workdescription"],
  price: ["price", "total", "amount", "jobtotal", "totalprice", "revenue", "invoicetotal", "totalamount", "grandtotal"],
  completed: ["completed", "iscompleted", "status", "jobstatus", "visitstatus", "done"],
  tech: ["roleassignmentstech", "tech", "technician", "assignedto", "crew", "team", "assignees"],
  rep: ["roleassignmentsrep", "salesguy", "salesperson", "rep", "soldby"],
  invoiceNumber: ["invoicenumber", "invoiceno", "number", "invoice"],
  dueDate: ["duedate", "due", "paymentdue"],
  invoiceStatus: ["status", "invoicestatus", "paymentstatus", "paid"],
  balance: ["balance", "balancedue", "amountdue", "outstanding"],
  vendor: ["vendor", "payee", "merchant", "supplier", "store", "paidto"],
  category: ["categoryname", "category", "type", "expensetype", "account"],
  pinType: ["pintype", "status", "outcome", "result", "disposition", "pinstatus"],
  pinName: ["pinname", "name", "label"],
  role: ["role", "title", "position", "jobtitle"],
} as const;
type Field = keyof typeof ALIASES;

function picker(header: string[]) {
  const idx = new Map<string, number>();
  header.forEach((h, i) => {
    const k = norm(h);
    if (!idx.has(k)) idx.set(k, i);
  });
  const col = (f: Field) => {
    for (const a of ALIASES[f]) if (idx.has(a)) return idx.get(a)!;
    return -1;
  };
  const cache = new Map<Field, number>();
  return {
    has: (f: Field) => col(f) >= 0,
    get: (row: string[], f: Field): string | null => {
      if (!cache.has(f)) cache.set(f, col(f));
      const i = cache.get(f)!;
      return i >= 0 ? (row[i] ?? null) : null;
    },
  };
}

// ---------- file detection ----------

function kindFromName(name: string): ImportKind | null {
  const n = name.toLowerCase().replace(/^.*\//, "");
  if (/(map_?pins?|pins|canvass|doors?|knocks?)/.test(n)) return "pins";
  if (/invoice/.test(n)) return "invoices";
  if (/expense|bills?\b|receipt/.test(n)) return "expenses";
  if (/(jobs?|visits?|appointments?|work_?orders?|bookings?)/.test(n)) return "jobs";
  if (/(crew|team|employees?|staff|users?|technicians?)/.test(n)) return "people";
  if (/(customers?|clients?|contacts?|accounts?)/.test(n)) return "customers";
  return null;
}

function kindFromHeader(header: string[]): ImportKind | null {
  const p = picker(header);
  if (p.has("lat") && p.has("pinType")) return "pins";
  if (p.has("invoiceNumber") && p.has("price")) return "invoices";
  if (p.has("vendor") && p.has("price")) return "expenses";
  if (p.has("date") && p.has("price") && (p.has("customerId") || p.has("customerName"))) return "jobs";
  if ((p.has("first") || p.has("name")) && (p.has("phone") || p.has("email") || p.has("address"))) return "customers";
  return null;
}

export function sourceOf(names: string[]): string {
  const all = names.join(" ").toLowerCase();
  for (const s of ["revdek", "jobber", "housecall", "servicetitan", "workiz", "markate", "gorilladesk", "squeegee"]) if (all.includes(s)) return s;
  return "file";
}

// ---------- readers ----------

function link(p: ReturnType<typeof picker>, r: string[]): CustomerLink {
  const first = clean(p.get(r, "customerFirst"), 80);
  const last = clean(p.get(r, "customerLast"), 80);
  return {
    ref: clean(p.get(r, "customerId"), 120),
    name: [first, last].filter(Boolean).join(" ") || clean(p.get(r, "customerName"), 160),
    email: clean(p.get(r, "customerEmail"), 200)?.toLowerCase() ?? null,
    phone: clean(p.get(r, "customerPhone"), 40),
  };
}

/**
 * files: name → CSV text. Returns everything we understood plus a list of rows we skipped.
 * Duplicate refs within a file keep the first row.
 */
export function readCrmExport(files: { name: string; text: string }[]): ImportBundle {
  const out: ImportBundle = { source: sourceOf(files.map((f) => f.name)), customers: [], jobs: [], invoices: [], expenses: [], pins: [], people: [], files: [], skipped: [] };
  const seen = { customers: new Set<string>(), jobs: new Set<string>(), invoices: new Set<string>(), expenses: new Set<string>(), pins: new Set<string>() };
  const skip = (file: string, row: number, reason: string) => {
    if (out.skipped.length < 500) out.skipped.push({ file, row, reason });
  };

  for (const f of files) {
    const table = parseCsv(f.text).filter((r) => r.some((c) => c.trim() !== ""));
    const short = f.name.replace(/^.*\//, "");
    if (table.length < 1) {
      out.files.push({ name: short, kind: null, rows: 0 });
      continue;
    }
    const [header, ...rows] = table;
    const kind = kindFromName(short) ?? kindFromHeader(header);
    // Some CRMs put a "notice" row in a file with nothing to export.
    const usable = header.length > 1 ? rows : [];
    out.files.push({ name: short, kind, rows: kind ? usable.length : 0 });
    if (!kind) continue;
    const p = picker(header);

    usable.forEach((r, i) => {
      const line = i + 2;
      const id = clean(p.get(r, "id"), 120);
      if (kind === "customers") {
        let first = clean(p.get(r, "first"), 80);
        let last = clean(p.get(r, "last"), 80);
        const company = clean(p.get(r, "company"), 120);
        if (!first && !last) ({ first, last } = splitName(clean(p.get(r, "name"), 160)));
        if (!first && !last && !company) return skip(short, line, "No name");
        const email = clean(p.get(r, "email"), 200)?.toLowerCase() ?? null;
        const phone = clean(p.get(r, "phone"), 40);
        const ref = id ?? email ?? phone ?? `${first ?? ""} ${last ?? ""} ${company ?? ""}`.trim().toLowerCase();
        if (seen.customers.has(ref)) return skip(short, line, "Listed twice");
        seen.customers.add(ref);
        const lat = parseNum(p.get(r, "lat"));
        const lng = parseNum(p.get(r, "lng"));
        let address = parseAddress(p.get(r, "address"), lat, lng);
        const street = clean(p.get(r, "street"), 200);
        if (street) {
          address = {
            line1: [street, clean(p.get(r, "street2"), 200)].filter(Boolean).join(", "),
            city: clean(p.get(r, "city"), 80),
            province: clean(p.get(r, "province"), 40)?.toUpperCase().slice(0, 2) ?? null,
            postalCode: clean(p.get(r, "postal"), 20)?.toUpperCase() ?? null,
            country: COUNTRY[(p.get(r, "country") ?? "").trim().toLowerCase()] ?? null,
            lat,
            lng,
          };
        }
        if (address && address.line1.length < 3) address = null;
        const tags = (clean(p.get(r, "tags"), 300) ?? "").split(/[,;]/).map((t) => t.trim()).filter((t) => t && !/^none\b/i.test(t));
        out.customers.push({ ref, firstName: first, lastName: last, companyName: company, email, phone, notes: clean(p.get(r, "notes"), 5000), tags, address });
      } else if (kind === "jobs") {
        const c = link(p, r);
        if (!c.ref && !c.name && !c.email && !c.phone) return skip(short, line, "No customer");
        const date = parseDate(p.get(r, "date"));
        const ref = id ?? `${c.ref ?? c.name}|${date}|${p.get(r, "price")}`;
        if (seen.jobs.has(ref)) return skip(short, line, "Listed twice");
        seen.jobs.add(ref);
        const people = [
          clean(p.get(r, "tech"), 200) && `Tech: ${clean(p.get(r, "tech"), 200)}`,
          clean(p.get(r, "rep"), 200) && `Sold by: ${clean(p.get(r, "rep"), 200)}`,
        ].filter(Boolean);
        const notes = [clean(p.get(r, "notes"), 4000), ...people].filter(Boolean).join("\n") || null;
        out.jobs.push({
          ref,
          customer: c,
          date,
          time: parseTime(p.get(r, "time")) ?? parseTime(p.get(r, "date")),
          services: parseServices(clean(p.get(r, "services"), 1000)),
          priceCents: Math.max(0, parseMoney(p.get(r, "price")) ?? 0),
          completed: isTrue(p.get(r, "completed")),
          address: clean(p.get(r, "address"), 300) ?? clean(p.get(r, "customerAddress"), 300),
          notes,
        });
      } else if (kind === "invoices") {
        const c = link(p, r);
        const amount = parseMoney(p.get(r, "price"));
        if (amount == null || amount <= 0) return skip(short, line, "No amount");
        if (!c.ref && !c.name && !c.email && !c.phone) return skip(short, line, "No customer");
        const number = clean(p.get(r, "invoiceNumber"), 60);
        const ref = id ?? number ?? `${c.ref ?? c.name}|${p.get(r, "date")}|${amount}`;
        if (seen.invoices.has(ref)) return skip(short, line, "Listed twice");
        seen.invoices.add(ref);
        const balance = parseMoney(p.get(r, "balance"));
        const status = (p.get(r, "invoiceStatus") ?? "").trim().toLowerCase();
        out.invoices.push({
          ref,
          customer: c,
          number,
          date: parseDate(p.get(r, "date")),
          dueDate: parseDate(p.get(r, "dueDate")),
          amountCents: amount,
          paid: status === "paid" || status === "true" || status === "closed" || (balance != null && balance <= 0),
        });
      } else if (kind === "expenses") {
        const amount = parseMoney(p.get(r, "price"));
        if (amount == null || amount <= 0) return skip(short, line, "No amount");
        const vendor = clean(p.get(r, "vendor"), 200) ?? "Unknown vendor";
        const date = parseDate(p.get(r, "date"));
        const ref = id ?? `${vendor}|${date}|${amount}`;
        if (seen.expenses.has(ref)) return skip(short, line, "Listed twice");
        seen.expenses.add(ref);
        out.expenses.push({ ref, vendor, amountCents: amount, date, category: clean(p.get(r, "category"), 80) ?? "Other", notes: clean(p.get(r, "notes"), 2000) });
      } else if (kind === "pins") {
        const lat = parseNum(p.get(r, "lat"));
        const lng = parseNum(p.get(r, "lng"));
        if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return skip(short, line, "No map position");
        const ref = id ?? `${lat.toFixed(6)},${lng.toFixed(6)}`;
        if (seen.pins.has(ref)) return skip(short, line, "Listed twice");
        seen.pins.add(ref);
        out.pins.push({
          ref,
          lat,
          lng,
          status: pinStatusOf(p.get(r, "pinType")),
          name: clean(p.get(r, "pinName"), 200),
          address: clean(p.get(r, "customerAddress"), 300) ?? clean(p.get(r, "address"), 300),
          customerRef: clean(p.get(r, "customerId"), 120),
        });
      } else if (kind === "people") {
        const name = clean(p.get(r, "name"), 120) ?? [clean(p.get(r, "first"), 60), clean(p.get(r, "last"), 60)].filter(Boolean).join(" ");
        if (!name) return skip(short, line, "No name");
        out.people.push({ name, role: clean(p.get(r, "role"), 60), email: clean(p.get(r, "email"), 200)?.toLowerCase() ?? null, phone: clean(p.get(r, "phone"), 40) });
      }
    });
  }
  return out;
}

export const IMPORT_BATCH = { customers: 100, jobs: 100, invoices: 100, expenses: 200, pins: 500 } as const;
