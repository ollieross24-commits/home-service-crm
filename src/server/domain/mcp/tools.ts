import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { can, type Actor } from "../_core/actor";
import { listCustomers, getCustomerProfile } from "../customers";
import { getJob, listBookingRequests, listJobs } from "../jobs";
import { listEstimates } from "../estimates";
import { listInvoices } from "../invoices";
import { listLeads } from "../leads";
import { addNote } from "../notes";
import { formUrls, listForms } from "../forms";
import { aiInstructions } from "@/lib/ad-pages";

/**
 * What Claude or ChatGPT can do through a link. Each tool calls the same domain code as the app, as the person who
 * made the link, so permissions and visibility are the app's own. Results are written out field by field (never a raw
 * database row), and money is left out for anyone the app doesn't show prices to.
 *
 * Nothing here sends a message, takes a payment, deletes anything or changes who can do what.
 */

export type McpTool = {
  name: string;
  title: string;
  description: string;
  schema: z.ZodObject;
  /** Needs the link's "Allow changes" switch. */
  write: boolean;
  run: (actor: Actor, args: never) => Promise<unknown>;
};

const MAX_ROWS = 50;
const prices = (a: Actor) => can(a, "jobs.view_prices");
const limit = z.number().int().min(1).max(MAX_ROWS).default(20).describe(`How many to return (up to ${MAX_ROWS})`);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-14");

/** A calendar day (YYYY-MM-DD) as the start of that day where the business is. */
function startOfDay(ymd: string, tz: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new TZDate(y, m - 1, d, 0, 0, 0, tz);
}

function define<S extends z.ZodObject>(t: { name: string; title: string; description: string; schema: S; write?: boolean; run: (actor: Actor, args: z.output<S>) => Promise<unknown> }): McpTool {
  return { ...t, write: t.write ?? false, run: t.run as McpTool["run"] };
}

export const MCP_TOOLS: McpTool[] = [
  define({
    name: "search_customers",
    title: "Search customers",
    description: "Find customers by name, company, email, phone or street. Returns contact details, how many jobs they have had, their last service and next booked job.",
    schema: z.object({ query: z.string().trim().max(100).optional().describe("Part of a name, company, email, phone number or street"), limit }),
    run: async (actor, a) => {
      const r = await listCustomers(actor, { q: a.query, pageSize: a.limit });
      return {
        total: r.total,
        customers: r.rows.map((c) => ({
          id: c.id,
          name: c.displayName,
          company: c.companyName,
          email: c.email,
          phone: c.phone,
          address: c.address,
          tags: c.tags,
          source: c.sourceName,
          jobs: c.jobCount,
          lastServiceAt: c.lastServiceAt,
          nextJobAt: c.nextJobAt,
          archived: !!c.archivedAt,
          ...(prices(actor) ? { lifetimeRevenueCents: c.lifetimeRevenueCents } : {}),
        })),
      };
    },
  }),
  define({
    name: "get_customer",
    title: "Get a customer",
    description: "One customer's details, addresses, recent jobs and notes.",
    schema: z.object({ id: z.uuid().describe("The customer's id from search_customers") }),
    run: async (actor, a) => {
      const p = await getCustomerProfile(actor, a.id);
      if (typeof p.mergedIntoId === "string") return { mergedInto: p.mergedIntoId };
      const c = p.customer;
      return {
        id: c.id,
        name: c.displayName,
        company: c.companyName,
        email: c.email,
        phone: c.phone,
        tags: c.tags,
        source: p.sourceName,
        addresses: p.addresses.map((x) => ({ line1: x.line1, line2: x.line2, city: x.city, province: x.province, postalCode: x.postalCode, primary: x.isPrimary })),
        jobs: p.jobs.slice(0, 20).map((j) => ({ id: j.id, number: j.number, title: j.title, status: j.status, startsAt: j.startsAt, completedAt: j.completedAt, ...(prices(actor) ? { totalCents: j.totalCents, paymentStatus: j.paymentStatus } : {}) })),
        notes: p.notes.slice(0, 10).map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt })),
      };
    },
  }),
  define({
    name: "list_jobs",
    title: "List jobs",
    description: "Jobs between two dates (inclusive), earliest first. Use it for today's schedule, next week, or a customer's history.",
    schema: z.object({
      from: day.describe("First day, YYYY-MM-DD"),
      to: day.describe("Last day, YYYY-MM-DD"),
      status: z.array(z.enum(["unscheduled", "scheduled", "rescheduled", "en_route", "started", "completed", "cancelled"])).optional(),
      customerId: z.uuid().optional(),
      limit,
    }),
    run: async (actor, a) => {
      const r = await listJobs(actor, { from: startOfDay(a.from, actor.timezone), to: addDays(startOfDay(a.to, actor.timezone), 1), status: a.status, customerId: a.customerId, pageSize: a.limit });
      return {
        total: r.total,
        jobs: r.rows.map((j) => ({
          id: j.id,
          number: j.number,
          title: j.title,
          status: j.status,
          startsAt: j.startsAt,
          endsAt: j.endsAt,
          customer: j.customerName,
          customerPhone: j.customerPhone,
          address: j.address,
          ...(prices(actor) ? { totalCents: j.totalCents, paymentStatus: j.paymentStatus } : {}),
        })),
      };
    },
  }),
  define({
    name: "get_job",
    title: "Get a job",
    description: "One job's details: customer, address, what is being done, who is assigned, instructions and checklist.",
    schema: z.object({ id: z.uuid().describe("The job's id from list_jobs") }),
    run: async (actor, a) => {
      const j = await getJob(actor, a.id);
      const money = prices(actor);
      return {
        id: j.job.id,
        number: j.job.number,
        title: j.job.title,
        status: j.job.status,
        startsAt: j.job.startsAt,
        endsAt: j.job.endsAt,
        customer: { id: j.customer.id, name: j.customer.displayName, phone: j.customer.phone },
        address: j.address ? [j.address.line1, j.address.city].filter(Boolean).join(", ") : null,
        instructions: j.job.instructions,
        crew: j.crewName,
        items: j.items.map((i) => ({ name: i.name, quantity: i.quantity, ...(money ? { unitPriceCents: i.unitPriceCents } : {}) })),
        checklist: j.checklist.map((c) => ({ label: c.label, done: !!c.doneAt })),
        ...(money ? { totalCents: j.job.totalCents, paymentStatus: j.job.paymentStatus } : {}),
      };
    },
  }),
  define({
    name: "list_estimates",
    title: "List estimates",
    description: "Estimates, newest first, with status and total. Filter by status (draft, sent, viewed, accepted, declined, expired) or search by customer or title.",
    schema: z.object({ status: z.array(z.string().max(20)).max(6).optional(), query: z.string().trim().max(100).optional(), limit }),
    run: async (actor, a) => {
      const r = await listEstimates(actor, { q: a.query, status: a.status, pageSize: a.limit });
      return {
        total: r.total,
        byStatus: r.summary.map((s) => ({ status: s.status, count: s.n, valueCents: s.value })),
        estimates: r.rows.map((e) => ({ id: e.id, number: e.number, title: e.title, status: e.status, totalCents: e.totalCents, customer: e.recipientName, createdAt: e.createdAt, sentAt: e.sentAt, validUntil: e.validUntil })),
      };
    },
  }),
  define({
    name: "list_invoices",
    title: "List invoices",
    description: "Invoices, newest first, with totals and balances. Use status 'unpaid' or 'overdue' to see who owes money.",
    schema: z.object({ status: z.enum(["unpaid", "overdue", "paid", "draft", "open", "partially_paid", "void"]).optional(), query: z.string().trim().max(100).optional(), limit }),
    run: async (actor, a) => {
      const r = await listInvoices(actor, { q: a.query, status: a.status, pageSize: a.limit });
      return {
        total: r.total,
        outstandingCents: r.summary.outstandingCents,
        overdueCents: r.summary.overdueCents,
        overdueCount: r.summary.overdueCount,
        invoices: r.rows.map((i) => ({ id: i.id, number: i.number, status: i.status, customer: i.customerName, issuedAt: i.issuedAt, dueDate: i.dueDate, totalCents: i.totalCents, paidCents: i.amountPaidCents, balanceCents: i.balanceCents, overdue: i.overdue })),
      };
    },
  }),
  define({
    name: "list_leads",
    title: "List leads",
    description: "Leads, newest first, with their stage, source and when they were last contacted.",
    schema: z.object({ query: z.string().trim().max(100).optional(), includeClosed: z.boolean().default(false), limit }),
    run: async (actor, a) => {
      const rows = await listLeads(actor, { q: a.query, includeClosed: a.includeClosed }, a.limit);
      return {
        leads: rows.map((l) => ({
          id: l.id,
          name: l.displayName,
          email: l.email,
          phone: l.phone,
          address: [l.addressLine1, l.city].filter(Boolean).join(", ") || null,
          stage: l.stageName,
          source: l.sourceName,
          owner: l.ownerName,
          services: l.servicesInterested,
          createdAt: l.createdAt,
          lastContactedAt: l.lastContactedAt,
          openTasks: l.openTasks,
          ...(prices(actor) ? { estimatedValueCents: l.estimatedValueCents } : {}),
        })),
      };
    },
  }),
  define({
    name: "list_booking_requests",
    title: "List online booking requests",
    description: "Times customers asked for online that still need a yes or no from the business.",
    schema: z.object({}),
    run: async (actor) => {
      const rows = await listBookingRequests(actor);
      return {
        requests: rows.map((r) => ({ jobId: r.id, number: r.number, title: r.title, customer: r.customerName, phone: r.phone, email: r.email, address: [r.line1, r.city].filter(Boolean).join(", ") || null, requestedStart: r.requestedStart, requestedEnd: r.requestedEnd, requestedAt: r.requestedAt, ...(prices(actor) ? { totalCents: r.totalCents } : {}) })),
      };
    },
  }),
  define({
    name: "get_ad_page_instructions",
    title: "Get ad landing page instructions",
    description: "How to build an ad landing page on the business's own website so its answers arrive in Squall as leads: the offer, the address to send the form to, the field names and what comes back. Use this before writing or changing such a page. You design the questions.",
    schema: z.object({}),
    run: async (actor) => {
      const pages = (await listForms(actor)).filter(({ f }) => f.settings.kind === "ai" && f.active);
      if (!pages.length) return { pages: [], next: "There is no page for an AI yet. Ask the owner to press \"Let my AI design one\" in Squall under Settings, Website forms." };
      return { pages: pages.map(({ f }) => ({ name: f.name, instructions: aiInstructions({ submitUrl: formUrls(f.publicId).submit, orgName: actor.organizationName, settings: f.settings }) })) };
    },
  }),
  define({
    name: "add_note",
    title: "Add a note",
    description: "Add a note to a customer, lead, job or estimate. This only saves the note; nothing is sent to anyone.",
    schema: z.object({ entityType: z.enum(["customer", "lead", "job", "estimate"]), entityId: z.uuid(), body: z.string().trim().min(1).max(5000) }),
    write: true,
    run: async (actor, a) => {
      const r = await addNote(actor, { entityType: a.entityType, entityId: a.entityId, body: a.body, pinned: false });
      if (!r.ok) throw new Error(r.error.message);
      return { noteId: r.data.id, saved: true };
    },
  }),
];

export const toolByName = (name: string) => MCP_TOOLS.find((t) => t.name === name);
