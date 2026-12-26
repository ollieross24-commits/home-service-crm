import "server-only";
import { z } from "zod";
import { homeFor, isServiceBusiness } from "@/lib/industries";
import type { ChatCard } from "@/lib/ai-chat";
import { formatDay, formatInTz, isIsoDay } from "@/lib/dates";
import { localInputToIso } from "@/lib/tz-input";
import { formatMoney } from "@/lib/money";
import { can, type Actor } from "../_core/actor";
import { precondition, type Result } from "../_core/errors";
import { MCP_TOOLS } from "../mcp/tools";
import { createCustomer, getCustomerProfile } from "../customers";
import { assignableMembers, createJob, getJob, scheduleJob } from "../jobs";
import { addNote, createTask, listMyOpenTasks } from "../notes";
import { listServices, resolveServiceTax } from "../pricebook";
import { revenueForecast, revenuePanel } from "../dashboard";
import { sendSms } from "../inbox";
import { aiOutlook } from "./outlook";
import { saveAnswer, saveNote, training } from "./training";

/**
 * What the assistant can look up, and what it can propose. Looking things up runs the app's own code as the person
 * asking. A change is only ever prepared here: it becomes a card with the exact details, and `run` is called with
 * those same details after the person approves it.
 */

export type ReadTool = { kind: "read"; name: string; description: string; schema: z.ZodType; run: (actor: Actor, args: never) => Promise<unknown> };
export type Prepared = Pick<ChatCard, "title" | "action" | "lines" | "args">;
export type ChangeTool = {
  kind: "change";
  name: string;
  description: string;
  schema: z.ZodType;
  /** Checks what the AI asked for against real records and writes out what would happen. */
  prepare: (actor: Actor, args: never) => Promise<Prepared>;
  run: (actor: Actor, args: never) => Promise<{ note: string; href?: string }>;
  /** Words that go to a customer, checked for claims nobody made. */
  words?: string;
};
export type Tool = ReadTool | ChangeTool;

const read = <S extends z.ZodType>(t: { name: string; description: string; schema: S; run: (actor: Actor, a: z.output<S>) => Promise<unknown> }): ReadTool => ({ kind: "read", ...t, run: t.run as ReadTool["run"] });
const change = <S extends z.ZodType, A extends Record<string, unknown>>(t: {
  name: string;
  description: string;
  schema: S;
  prepare: (actor: Actor, a: z.output<S>) => Promise<Omit<Prepared, "args"> & { args: A }>;
  run: (actor: Actor, a: A) => Promise<{ note: string; href?: string }>;
  words?: keyof A & string;
}): ChangeTool => ({ kind: "change", ...t, prepare: t.prepare as unknown as ChangeTool["prepare"], run: t.run as unknown as ChangeTool["run"] });

const ok = <T>(r: Result<T>): T => {
  if (!r.ok) throw precondition(Object.values(r.error.fieldErrors ?? {})[0]?.[0] ?? r.error.message);
  return r.data;
};
const when = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use a local date and time like 2026-12-29T09:00").describe("Local date and time, like 2026-12-29T09:00");
const text = (most: number, about: string) => z.string().trim().min(1).max(most).describe(about);
const maybe = (most: number, about: string) => z.string().trim().max(most).nullish().transform((v) => v || null).describe(about);

function instant(local: string, tz: string) {
  const iso = isIsoDay(local.slice(0, 10)) ? localInputToIso(local, tz) : null;
  if (!iso) throw precondition("That isn't a real date and time.");
  return iso;
}
const spoken = (iso: string, tz: string) => formatInTz(iso, tz, "EEEE, MMM d, yyyy 'at' h:mm a");
const ahead = (iso: string) => {
  if (new Date(iso) < new Date()) throw precondition("That time has already passed.");
  return iso;
};
const GOES_OUT = { label: "Also", value: "Any booking messages you have switched on go to the customer as usual" };

// ---- Looking things up ----

export const numbers = read({
  name: "business_numbers",
  description: "Money for this month, last month, this week and this year so far: revenue from finished jobs, money collected, expenses, profit, number of jobs, and the monthly goal.",
  schema: z.object({}),
  run: async (actor) => {
    const [month, last, week, year] = await Promise.all([revenuePanel(actor, "month"), revenuePanel(actor, "month", 1), revenuePanel(actor, "week"), revenuePanel(actor, "year")]);
    const pick = (p: typeof month) => p && { from: p.start, revenueCents: p.totals.revenue, collectedCents: p.totals.collected, expensesCents: p.totals.expenses, profitCents: p.totals.profit, jobsFinished: p.totals.jobs };
    return { thisMonth: pick(month), lastMonth: pick(last), thisWeek: pick(week), thisYear: pick(year) };
  },
});
const projection = read({
  name: "revenue_projection",
  description: "The expected revenue for each of the next 12 months, already worked out. Say these amounts as they are.",
  schema: z.object({}),
  run: async (actor) => {
    const f = (await aiOutlook(actor))?.forecast ?? (await revenueForecast(actor));
    if (f?.status !== "ready") return "There isn't enough finished work yet for a projection. On the dashboard, under Next 12 months, it can also be worked out from what the owner tells the AI about their year.";
    return { next12MonthsCents: f.total.expected, last12MonthsCents: f.lastYear, months: f.months.map((m) => ({ month: formatInTz(`${m.key}-01T12:00:00Z`, "UTC", "MMMM yyyy"), ...(m.closed ? { closed: true } : { expectedCents: m.expected }) })) };
  },
});
const unanswered = read({
  name: "training_questions",
  description: "What this business's AI still has to be taught: the questions nobody answered yet, each with its key.",
  schema: z.object({}),
  run: async (actor) => {
    const t = await training(actor);
    const done = new Set(t.notes.flatMap((n) => (n.kind === "answer" && n.key ? [n.key] : [])));
    const open = t.questions.filter((q) => !done.has(q.key));
    return { answered: t.questions.length - open.length, of: t.questions.length, open: open.map((q) => ({ key: q.key, question: q.question, ...(t.skipped.includes(q.key) ? { skipped: true } : {}) })) };
  },
});
const prices = read({
  name: "price_book",
  description: "The services this business sells, with prices and how long each takes. Look here before booking a job.",
  schema: z.object({}),
  run: async (actor) => (await listServices(actor)).slice(0, 80).map((s) => ({ name: s.name, unit: s.unit, minutes: s.defaultDurationMinutes, ...(can(actor, "jobs.view_prices") ? { priceCents: s.defaultPriceCents } : {}) })),
});
const crew = read({ name: "team", description: "The people who can be put on a job.", schema: z.object({}), run: async (actor) => (await assignableMembers(actor)).map((m) => m.name) });
const todos = read({
  name: "open_tasks",
  description: "Your own open tasks, soonest first.",
  schema: z.object({}),
  run: async (actor) => (await listMyOpenTasks(actor, { limit: 30 })).map((t) => ({ title: t.title, dueAt: t.dueAt, details: t.description })),
});
const prospects = read({
  name: "search_prospects",
  description: "Find prospects by company, person, city, email or phone. Without words it gives the newest ones.",
  schema: z.object({ query: maybe(100, "Part of a name, city, email or phone number") }),
  run: async (actor, a) => {
    const r = await (await import("../outbound")).listProspects(actor, { q: a.query ?? undefined });
    return { total: r.total, prospects: r.rows.slice(0, 20).map((p) => ({ id: p.id, company: p.company, person: p.contactName, city: p.city, phone: p.phone, email: p.email, stage: p.stage, owner: p.owner, nextCallAt: p.nextCallAt })) };
  },
});
const queue = read({
  name: "call_queue",
  description: "Who to call next, best first: callbacks that are due, follow-ups, then people never called.",
  schema: z.object({}),
  run: async (actor) => (await (await import("../outbound")).dialerQueue(actor, { limit: 12 })).map((p) => ({ id: p.id, company: p.company, person: p.contactName, phone: p.phone, why: p.bucket.replace("_", " "), nextCallAt: p.nextCallAt, officeHoursThereNow: p.windowOpen })),
});
export const calling = read({
  name: "sales_numbers",
  description: "Calls, conversations and meetings booked today and in the last 7 days, the pipeline, deals won and callbacks that are due.",
  schema: z.object({}),
  run: async (actor) => {
    const h = await (await import("../outbound")).outboundHome(actor);
    const stats = (s: typeof h.today) => ({ calls: s.dials, conversations: s.connects, meetings: s.meetings });
    return {
      today: stats(h.today),
      last7Days: stats(h.week),
      prospects: h.pipe.total,
      readyToCall: h.pipe.ready,
      openDeals: h.pipe.open,
      openDealsMonthlyCents: h.pipe.openMonthly,
      wonClients: h.pipe.wonCount,
      wonMonthlyCents: h.pipe.wonMonthly,
      callbacks: h.due.map((d) => ({ company: d.company, person: d.contactName, phone: d.phone, at: d.nextCallAt })),
      meetings: h.meetings,
    };
  },
});
const machines = read({
  name: "machines_to_visit",
  description: "Every vending machine with how full it probably is, what it needs and open problem reports, emptiest first.",
  schema: z.object({}),
  run: async (actor) => {
    const [rows, reports] = await Promise.all([import("../vending/operations").then((m) => m.restockForecast(actor)), import("../vending/reports").then((m) => m.listOpenReports(actor))]);
    return {
      machines: rows
        .sort((a, b) => a.fillPct - b.fillPct)
        .slice(0, 25)
        .map((m) => ({ code: m.code, name: m.name, place: m.siteName, fullPercent: Math.round(m.fillPct), daysSinceVisit: m.daysSince, itemsNeeded: m.needs, openIssues: m.openIssues, lowest: m.slots.filter((s) => s.need > 0 && s.productName).sort((a, b) => b.need - a.need).slice(0, 4).map((s) => `${s.productName} (${s.need})`) })),
      reports: reports.slice(0, 15).map((r) => ({ machine: r.code, product: r.product, at: r.r.createdAt })),
    };
  },
});

// ---- Changes, each on a card first ----

const remember = change({
  name: "remember",
  description: "Remember a price, a rule or a fact about the business from now on, for example when the user says 'from now on' or 'remember'.",
  schema: z.object({ fact: text(500, "One plain sentence, in the user's own terms") }),
  prepare: async (_actor, a) => ({ title: "Remember this", action: "Remember", lines: [{ label: "Note", value: a.fact }], args: { fact: a.fact } }),
  run: async (actor, a) => {
    await saveNote(actor, { body: a.fact, source: "Ask Squall" });
    return { note: "Saved with your rules", href: "/settings/ai" };
  },
});

const answer = change({
  name: "answer_training_question",
  description: "Teach this business's AI the answer to one of its training questions, in the user's own words. Needs the question's key from training_questions.",
  schema: z.object({ key: z.string().min(1).max(60), answer: text(1500, "What the user said, nothing added") }),
  prepare: async (actor, a) => {
    const t = await training(actor);
    const q = t.questions.find((x) => x.key === a.key);
    if (!q) throw precondition(`There is no question with that key. The keys: ${t.questions.map((x) => x.key).join(", ")}.`);
    const had = t.notes.find((n) => n.kind === "answer" && n.key === a.key);
    return { title: "Teach the AI", action: "Save answer", lines: [{ label: "Question", value: q.question }, { label: "Answer", value: a.answer }, ...(had ? [{ label: "Replaces", value: had.body }] : [])], args: { key: a.key, answer: a.answer } };
  },
  run: async (actor, a) => {
    await saveAnswer(actor, { key: a.key, body: a.answer });
    return { note: "Learned", href: "/settings/ai" };
  },
});

const task = change({
  name: "create_task",
  description: "Add a task or reminder to the user's own list.",
  schema: z.object({ title: text(200, "What to do"), due: when.nullish() }),
  prepare: async (actor, a) => {
    const dueAt = a.due ? ahead(instant(a.due, actor.timezone)) : null;
    return { title: "Add a task", action: "Add task", lines: [{ label: "Task", value: a.title }, { label: "Due", value: dueAt ? spoken(dueAt, actor.timezone) : "No date" }], args: { title: a.title, dueAt } };
  },
  run: async (actor, a) => {
    ok(await createTask(actor, { title: a.title, dueAt: a.dueAt }));
    return { note: "Task added", href: homeFor(actor.industries) };
  },
});

const note = change({
  name: "add_note",
  description: "Write a note on a customer or a job. Only the team sees it.",
  schema: z.object({ on: z.enum(["customer", "job"]), id: z.uuid().describe("The customer's or job's id, from a lookup"), note: text(3000, "The note") }),
  prepare: async (actor, a) => {
    const about = a.on === "job" ? await getJob(actor, a.id).then((j) => `Job #${j.job.number}, ${j.customer.displayName}`) : (await person(actor, a.id)).displayName;
    return { title: "Add a note", action: "Add note", lines: [{ label: "On", value: about }, { label: "Note", value: a.note }], args: { on: a.on, id: a.id, note: a.note } };
  },
  run: async (actor, a) => {
    ok(await addNote(actor, { entityType: a.on, entityId: a.id, body: a.note, pinned: false }));
    return { note: "Note added", href: a.on === "job" ? `/jobs/${a.id}` : `/customers/${a.id}` };
  },
});

async function person(actor: Actor, id: string) {
  const p = await getCustomerProfile(actor, id);
  if (typeof p.mergedIntoId === "string") throw precondition("That customer was merged into another one. Look them up again.");
  return p.customer;
}

const customer = change({
  name: "add_customer",
  description: "Add a new customer. Search first, so nobody ends up in there twice.",
  schema: z.object({ firstName: maybe(80, "First name"), lastName: maybe(80, "Last name"), company: maybe(120, "Company"), phone: maybe(40, "Phone number"), email: maybe(200, "Email address"), street: maybe(200, "Street address"), city: maybe(80, "Town or city") }),
  prepare: async (_actor, a) => {
    if (!a.firstName && !a.lastName && !a.company) throw precondition("A customer needs a name or a company.");
    const lines = [
      { label: "Name", value: [a.firstName, a.lastName].filter(Boolean).join(" ") },
      { label: "Company", value: a.company ?? "" },
      { label: "Phone", value: a.phone ?? "" },
      { label: "Email", value: a.email ?? "" },
      { label: "Address", value: [a.street, a.city].filter(Boolean).join(", ") },
    ].filter((l) => l.value);
    return { title: "Add a customer", action: "Add customer", lines, args: a };
  },
  run: async (actor, a) => {
    const c = ok(await createCustomer(actor, { firstName: a.firstName, lastName: a.lastName, companyName: a.company, phone: a.phone, email: a.email, type: a.company ? "commercial" : "residential", address: a.street ? { line1: a.street, city: a.city } : null } as Parameters<typeof createCustomer>[1]));
    return { note: `${c.displayName} is added`, href: `/customers/${c.id}` };
  },
});

async function people(actor: Actor, names: string[] | null | undefined) {
  if (!names?.length) return [];
  const all = await assignableMembers(actor);
  return names.map((n) => {
    const hits = all.filter((m) => m.name.toLowerCase().includes(n.trim().toLowerCase()));
    if (hits.length !== 1) throw precondition(hits.length ? `More than one person is called ${n}: ${hits.map((h) => h.name).join(", ")}.` : `Nobody on the team is called ${n}. The team: ${all.map((m) => m.name).join(", ")}.`);
    return hits[0];
  });
}
const crewNames = z.array(z.string().trim().min(1).max(80)).max(8).nullish().describe("Names of the people to put on it");
const minutesWords = (m: number) => `${m >= 60 ? `${Math.floor(m / 60)} h` : ""}${m % 60 ? `${m >= 60 ? " " : ""}${m % 60} min` : ""}`;

const book = change({
  name: "book_job",
  description: "Book a job for an existing customer. Needs the customer's id from a lookup and services by their name in the price book.",
  schema: z.object({
    customerId: z.uuid(),
    services: z.array(z.object({ name: text(200, "The service's name in the price book"), quantity: z.number().positive().max(10_000).nullish(), price: z.number().min(0).max(1_000_000).nullish().describe("Price for one in dollars, only when the user gave a different one") })).min(1).max(10),
    start: when,
    minutes: z.number().int().min(15).max(960).nullish().describe("How long it takes, when the user said so"),
    crew: crewNames,
  }),
  prepare: async (actor, a) => {
    const [c, book, tax, on] = [await person(actor, a.customerId), await listServices(actor), await resolveServiceTax(actor), await people(actor, a.crew)];
    const items = a.services.map((s) => {
      const want = s.name.toLowerCase();
      const hit = book.find((b) => b.name.toLowerCase() === want) ?? book.find((b) => b.name.toLowerCase().includes(want) || want.includes(b.name.toLowerCase()));
      if (!hit) throw precondition(`"${s.name}" isn't in the price book. It has: ${book.slice(0, 40).map((b) => b.name).join(", ") || "nothing yet"}.`);
      return { serviceId: hit.id, name: hit.name, quantity: s.quantity ?? 1, unitPriceCents: s.price != null ? Math.round(s.price * 100) : hit.defaultPriceCents, taxRateBps: hit.taxable ? tax.defaultRateBps : null, durationMinutes: hit.defaultDurationMinutes };
    });
    const startsAt = ahead(instant(a.start, actor.timezone));
    const durationMinutes = a.minutes ?? Math.max(15, Math.min(960, items.reduce((n, i) => n + i.durationMinutes, 0)));
    const money = can(actor, "jobs.view_prices");
    return {
      title: "Book a job",
      action: "Book job",
      lines: [
        { label: "Customer", value: c.displayName },
        ...items.map((i) => ({ label: "Service", value: `${i.quantity === 1 ? "" : `${i.quantity} × `}${i.name}${money ? `, ${formatMoney(i.unitPriceCents, actor.currency)}${i.quantity === 1 ? "" : " each"} before tax` : ""}` })),
        { label: "When", value: `${spoken(startsAt, actor.timezone)}, ${minutesWords(durationMinutes)}` },
        { label: "Crew", value: on.map((p) => p.name).join(", ") || "Nobody yet" },
        GOES_OUT,
      ],
      args: { customerId: a.customerId, items, startsAt, durationMinutes, assigneeIds: on.map((p) => p.userId) },
    };
  },
  run: async (actor, a) => {
    const profile = await getCustomerProfile(actor, a.customerId);
    const home = profile.addresses?.find((x) => x.isPrimary) ?? profile.addresses?.[0];
    const j = ok(await createJob(actor, { ...a, addressId: home?.id ?? null } as Parameters<typeof createJob>[1]));
    return { note: `Booked as job #${j.number}`, href: `/jobs/${j.id}` };
  },
});

const move = change({
  name: "move_job",
  description: "Move a job to another time, or give it a time if it has none. Needs the job's id from a lookup.",
  schema: z.object({ jobId: z.uuid(), start: when, minutes: z.number().int().min(15).max(960).nullish(), crew: crewNames }),
  prepare: async (actor, a) => {
    const [j, on] = [await getJob(actor, a.jobId), await people(actor, a.crew)];
    if (["completed", "started", "en_route"].includes(j.job.status)) throw precondition("That job is finished or under way, so it can't be moved.");
    const startsAt = ahead(instant(a.start, actor.timezone));
    return {
      title: "Move a job",
      action: "Move job",
      lines: [
        { label: "Job", value: `#${j.job.number}, ${j.customer.displayName}` },
        { label: "Now", value: j.job.startsAt ? spoken(j.job.startsAt.toISOString(), actor.timezone) : "Not on the calendar" },
        { label: "Moves to", value: `${spoken(startsAt, actor.timezone)}${a.minutes ? `, ${minutesWords(a.minutes)}` : ""}` },
        ...(on.length ? [{ label: "Crew", value: on.map((p) => p.name).join(", ") }] : []),
        GOES_OUT,
      ],
      args: { id: a.jobId, startsAt, durationMinutes: a.minutes ?? null, ...(on.length ? { assigneeIds: on.map((p) => p.userId) } : {}) },
    };
  },
  run: async (actor, a) => {
    ok(await scheduleJob(actor, a));
    return { note: "Moved", href: `/jobs/${a.id}` };
  },
});

const texting = change({
  name: "text_customer",
  description: "Text a customer. Write the message the way the owner writes, with only facts you were given. Needs the customer's id from a lookup.",
  schema: z.object({ customerId: z.uuid(), message: text(1000, "The whole message, ready to send") }),
  words: "body",
  prepare: async (actor, a) => {
    const c = await person(actor, a.customerId);
    if (!c.phone) throw precondition(`${c.displayName} has no phone number.`);
    if (!c.smsOptIn) throw precondition(`${c.displayName} asked not to be texted.`);
    if (/\[[^\]]+\]/.test(a.message)) throw precondition("The message still has a gap in square brackets. Ask the user for what's missing.");
    // The number is part of what's approved, so a change to the customer in between can't send it somewhere else.
    return { title: `Text ${c.displayName}`, action: "Send text", lines: [{ label: "To", value: `${c.displayName}, ${c.phone}` }, { label: "Message", value: a.message }], args: { customerId: a.customerId, phone: c.phone, body: a.message } };
  },
  run: async (actor, a) => {
    const r = ok(await sendSms(actor, { customerId: a.customerId, phone: a.phone, body: a.body }));
    if (r.status === "failed" || r.status === "not_sent") throw precondition(r.error ?? "The text wasn't sent.");
    return { note: "Sent", href: `/inbox/${r.conversationId}` };
  },
});

const mcp = (...names: string[]) => MCP_TOOLS.filter((t) => names.includes(t.name) && !t.write).map((t): ReadTool => ({ kind: "read", name: t.name, description: t.description, schema: t.schema, run: t.run }));

/** Only what fits the business, so a small model doesn't have to choose between things it can't use. */
export function toolsFor(actor: Actor): Tool[] {
  const has = actor.industries ?? [];
  const out: Tool[] = [];
  if (isServiceBusiness(has)) {
    out.push(...mcp("search_customers", "get_customer", "list_jobs", "get_job", "list_estimates", "list_invoices", "list_leads", "list_booking_requests"));
    if (can(actor, "dashboard.financials")) out.push(numbers, projection);
    out.push(prices, crew, customer, book, move, texting, note);
  }
  if (has.includes("vending")) out.push(machines);
  if (has.includes("agency")) out.push(prospects, queue, calling);
  return [...out, todos, task, ...(can(actor, "settings.manage") ? [unanswered, remember, answer] : [])];
}
export const changeTool = (actor: Actor, name: string) => toolsFor(actor).find((t): t is ChangeTool => t.kind === "change" && t.name === name);

/** What a lookup found, short enough to read: amounts in dollars, times on the business's own clock, no links or empty fields. */
export function readable(v: unknown, actor: Actor): string {
  const tidy = (x: unknown, key = ""): unknown => {
    if (x instanceof Date) return formatInTz(x, actor.timezone, "EEE yyyy-MM-dd h:mm a");
    if (typeof x === "number" && /Cents$/.test(key)) return formatMoney(x, actor.currency);
    if (typeof x === "string" && isIsoDay(x)) return `${formatInTz(`${x}T12:00:00Z`, "UTC", "EEE")} ${formatDay(x)}`;
    if (typeof x === "string") return x.replace(/https?:\/\/\S+/gi, "(a link)").slice(0, 600);
    if (Array.isArray(x)) return x.map((y) => tidy(y));
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).flatMap(([k, y]) => (y === null || y === undefined || y === "" || (Array.isArray(y) && !y.length) ? [] : [[k.replace(/Cents$/, ""), tidy(y, k)]])));
    return x;
  };
  const s = JSON.stringify(tidy(v)) ?? "Nothing found";
  return s.length > 6000 ? `${s.slice(0, 6000)} (cut off here, there is more)` : s;
}
