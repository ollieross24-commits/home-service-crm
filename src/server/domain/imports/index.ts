import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addMinutes } from "date-fns";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { addresses, canvassPins, canvassStatuses, expenseCategories, importRefs, invoices, jobs, notes, organizations, services } from "@/server/db/schema";
import { defineCommand, query, type CommandContext } from "../_core/command";
import type { Actor } from "../_core/actor";
import { createCustomerInTx, findDuplicatesTx } from "../customers";
import { createJob } from "../jobs";
import { createInvoice, issueInTx } from "../invoices";
import { recordPayment } from "../payments";
import { createExpense, createExpenseCategory } from "../expenses";
import { ensureStatuses } from "../canvassing";

/**
 * Brings another CRM's export in, one batch at a time. The browser reads the files (src/lib/crm-import.ts)
 * and sends batches here: customers first, then jobs, invoices, expenses and map pins. Every row we save is
 * remembered in import_refs, so a re-run skips what's already in and later batches find earlier customers.
 *
 * Nothing here sends a message or starts an automation: old jobs must not trigger review requests and old
 * invoices must not email anyone. Money still goes through the normal invoice, payment and expense code so
 * the books balance, then the entries are dated to when they actually happened.
 */

const s = (max: number) => z.string().trim().max(max).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const cents = z.number().int().min(0).max(100_000_000);
const link = z.object({ ref: s(120), name: s(160), email: s(200), phone: s(40) });

const customerRow = z.object({
  ref: z.string().min(1).max(200),
  firstName: s(80),
  lastName: s(80),
  companyName: s(120),
  email: s(200),
  phone: s(40),
  notes: s(5000),
  tags: z.array(z.string().max(60)).max(20),
  address: z
    .object({ line1: z.string().max(200), city: s(80), province: s(2), postalCode: s(20), country: s(2), lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable() })
    .nullable(),
});
const jobRow = z.object({ ref: z.string().min(1).max(300), customer: link, date, time: z.string().regex(/^\d{2}:\d{2}$/).nullable(), services: z.array(z.string().max(200)).max(20), priceCents: cents, completed: z.boolean(), address: s(300), notes: s(5000) });
const invoiceRow = z.object({ ref: z.string().min(1).max(300), customer: link, number: s(60), date, dueDate: date, amountCents: cents, paid: z.boolean() });
const expenseRow = z.object({ ref: z.string().min(1).max(300), vendor: z.string().trim().min(1).max(120), amountCents: cents, date, category: z.string().trim().min(1).max(60), notes: s(1000) });
const pinRow = z.object({
  ref: z.string().min(1).max(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  status: z.enum(["not_home", "come_back", "not_interested", "interested", "quoted", "sold", "do_not_knock"]),
  name: s(200),
  address: s(300),
  customerRef: s(120),
});

export const importBatchInput = z.object({
  source: z.string().regex(/^[a-z0-9_-]{2,30}$/),
  batch: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("customers"), rows: z.array(customerRow).max(200) }),
    z.object({ kind: z.literal("jobs"), rows: z.array(jobRow).max(200) }),
    z.object({ kind: z.literal("invoices"), rows: z.array(invoiceRow).max(200) }),
    z.object({ kind: z.literal("expenses"), rows: z.array(expenseRow).max(500) }),
    z.object({ kind: z.literal("pins"), rows: z.array(pinRow).max(1000) }),
  ]),
});

export type ImportBatchResult = { created: number; matched: number; skipped: number; problems: string[] };

const REF_KIND = { customers: "customer", jobs: "job", invoices: "invoice", expenses: "expense", pins: "pin" } as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const dollars = (c: number) => (c / 100).toFixed(2);

async function refsFor(tx: Tx, orgId: string, source: string, kind: string, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await tx
    .select({ externalId: importRefs.externalId, entityId: importRefs.entityId })
    .from(importRefs)
    .where(and(eq(importRefs.organizationId, orgId), eq(importRefs.source, source), eq(importRefs.kind, kind), inArray(importRefs.externalId, [...new Set(ids)])));
  return new Map(rows.map((r) => [r.externalId, r.entityId]));
}

async function saveRef(tx: Tx, orgId: string, source: string, kind: string, externalId: string, entityId: string) {
  await tx.insert(importRefs).values({ organizationId: orgId, source, kind, externalId, entityId }).onConflictDoNothing();
}

/** A date + time in the business's own timezone. */
function localDateTime(d: string, t: string | null, tz: string) {
  const [y, m, day] = d.split("-").map(Number);
  const [h, min] = (t ?? "09:00").split(":").map(Number);
  return new Date(new TZDate(y, m - 1, day, h, min, tz).getTime());
}

export const importCrmBatch = defineCommand({
  name: "imports.batch",
  permission: "settings.manage",
  input: importBatchInput,
  run: async (ctx, { source, batch }) => {
    const { tx, actor } = ctx;
    const orgId = actor.organizationId;
    // Sub-commands run quietly: no automations, texts or emails for history.
    const quiet = (t: Tx): CommandContext => ({ actor, tx: t, emit: async () => {} });
    const out: ImportBatchResult = { created: 0, matched: 0, skipped: 0, problems: [] };
    const [org] = await tx.select({ timezone: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
    const tz = org?.timezone ?? "America/Halifax";
    const kind = REF_KIND[batch.kind];
    const done = await refsFor(tx, orgId, source, kind, batch.rows.map((r) => r.ref));
    const problem = (label: string, e: unknown) => {
      out.skipped++;
      const msg = e instanceof Error ? e.message : String(e);
      if (out.problems.length < 25) out.problems.push(`${label}: ${msg.slice(0, 160)}`);
    };
    /** Each row in its own savepoint, so one bad row never loses the rest of the batch. */
    const each = async <R extends { ref: string }>(rows: R[], label: (r: R) => string, fn: (t: Tx, r: R) => Promise<"created" | "matched" | "skipped">) => {
      for (const r of rows) {
        if (done.has(r.ref)) {
          out.matched++;
          continue;
        }
        try {
          const res = await tx.transaction((sp) => fn(sp as unknown as Tx, r));
          out[res]++;
        } catch (e) {
          problem(label(r), e);
        }
      }
    };

    // Customers referenced by jobs, invoices and pins.
    const linkRefs = "rows" in batch ? batch.rows.flatMap((r) => ("customer" in r ? [r.customer.ref] : "customerRef" in r ? [r.customerRef] : [])).filter((x): x is string => !!x) : [];
    const custByRef = await refsFor(tx, orgId, source, "customer", linkRefs);

    /** Finds the customer for a job or invoice: same export, then same phone/email here, then makes one from the name. */
    async function customerFor(t: Tx, c: z.infer<typeof link>): Promise<string | null> {
      if (c.ref && custByRef.has(c.ref)) return custByRef.get(c.ref)!;
      const email = c.email && EMAIL.test(c.email) ? c.email : null;
      const dups = await findDuplicatesTx(t, orgId, { email, phone: c.phone });
      if (dups[0]) return dups[0].id;
      if (!c.name) return null;
      const [first, ...rest] = c.name.split(/\s+/);
      const made = await createCustomerInTx(quiet(t), { firstName: first, lastName: rest.join(" ") || null, email, phone: c.phone });
      if (c.ref) {
        await saveRef(t, orgId, source, "customer", c.ref, made.id);
        custByRef.set(c.ref, made.id);
      }
      return made.id;
    }

    if (batch.kind === "customers") {
      await each(
        batch.rows,
        (r) => `Customer ${[r.firstName, r.lastName].filter(Boolean).join(" ") || r.companyName || r.ref}`,
        async (t, r) => {
          const email = r.email && EMAIL.test(r.email) ? r.email.toLowerCase() : null;
          const dups = await findDuplicatesTx(t, orgId, { email, phone: r.phone });
          if (dups[0]) {
            await saveRef(t, orgId, source, "customer", r.ref, dups[0].id);
            return "matched";
          }
          const a = r.address && r.address.line1.length >= 3 ? r.address : null;
          const made = await createCustomerInTx(quiet(t), {
            firstName: r.firstName,
            lastName: r.lastName,
            companyName: r.companyName,
            type: r.companyName && !r.firstName ? "commercial" : "residential",
            email,
            phone: r.phone,
            tags: r.tags,
            address: a ? { line1: a.line1, city: a.city, province: a.province && /^[A-Za-z]{2}$/.test(a.province) ? a.province : null, postalCode: a.postalCode, lat: a.lat, lng: a.lng } : null,
          });
          if (a?.country && a.country !== "CA" && made.addressId) await t.update(addresses).set({ country: a.country }).where(eq(addresses.id, made.addressId));
          if (r.notes) await t.insert(notes).values({ organizationId: orgId, entityType: "customer", entityId: made.id, body: r.notes, authorId: actor.userId });
          await saveRef(t, orgId, source, "customer", r.ref, made.id);
          return "created";
        },
      );
    }

    if (batch.kind === "jobs") {
      const names = [...new Set(batch.rows.flatMap((r) => r.services))];
      const priced = names.length
        ? await tx
            .select({ id: services.id, name: services.name })
            .from(services)
            .where(and(eq(services.organizationId, orgId), sql`lower(${services.name}) in (${sql.join(names.map((n) => sql`${n.toLowerCase()}`), sql`, `)})`))
        : [];
      const serviceId = (n: string) => priced.find((p) => p.name.toLowerCase() === n.toLowerCase())?.id ?? null;
      await each(
        batch.rows,
        (r) => `Job on ${r.date ?? "no date"} for ${r.customer.name ?? "customer " + (r.customer.ref ?? "")}`,
        async (t, r) => {
          const customerId = await customerFor(t, r.customer);
          if (!customerId) throw new Error("couldn't find the customer");
          const name = r.services.join(", ") || "Service";
          const startsAt = r.date ? localDateTime(r.date, r.time, tz) : null;
          const job = await createJob.inTx(quiet(t), {
            customerId,
            items: [{ serviceId: r.services.length === 1 ? serviceId(r.services[0]) : null, name: name.slice(0, 200), quantity: 1, unitPriceCents: r.priceCents, taxRateBps: 0 }],
            startsAt: startsAt?.toISOString() ?? null,
            durationMinutes: 120,
            override: true,
            internalNotes: r.notes,
          });
          if (r.completed) {
            const at = startsAt ?? new Date();
            await t.update(jobs).set({ status: "completed", startedAt: at, completedAt: addMinutes(at, 120) }).where(eq(jobs.id, job.id));
          }
          await saveRef(t, orgId, source, "job", r.ref, job.id);
          return "created";
        },
      );
    }

    if (batch.kind === "invoices") {
      await each(
        batch.rows,
        (r) => `Invoice ${r.number ?? r.ref}`,
        async (t, r) => {
          const customerId = await customerFor(t, r.customer);
          if (!customerId) throw new Error("couldn't find the customer");
          if (r.amountCents <= 0) return "skipped";
          const inv = await createInvoice.inTx(quiet(t), {
            customerId,
            items: [{ serviceId: null, name: r.number ? `Services (${r.number})` : "Services", quantity: 1, unitPriceCents: r.amountCents, taxRateBps: 0 }],
            dueDate: r.dueDate ?? r.date,
            notes: r.number ? `Imported from ${source}: ${r.number}` : null,
          });
          // Posted on the day it was really issued and paid, so past months' reports come out right.
          const day = r.date ?? new Date().toISOString().slice(0, 10);
          const when = localDateTime(day, "12:00", tz);
          await issueInTx(quiet(t), inv.id, { on: when });
          await t.update(invoices).set({ createdAt: when }).where(eq(invoices.id, inv.id));
          if (r.paid) await recordPayment.inTx(quiet(t), { invoiceId: inv.id, amount: dollars(r.amountCents), method: "other", reference: r.number, receivedOn: day });
          // Attach it to the imported job it billed, when one matches by customer, day and amount.
          const [job] = await t.execute<{ id: string }>(sql`
            select j.id from jobs j join import_refs r on r.entity_id = j.id and r.kind = 'job' and r.organization_id = ${orgId}
            where j.organization_id = ${orgId} and j.customer_id = ${customerId} and j.total_cents = ${r.amountCents}
              and (j.starts_at at time zone ${tz})::date = ${day}::date
              and not exists (select 1 from invoices i where i.job_id = j.id and i.status <> 'void')
            limit 1`);
          if (job) await t.update(invoices).set({ jobId: job.id }).where(eq(invoices.id, inv.id));
          await saveRef(t, orgId, source, "invoice", r.ref, inv.id);
          return "created";
        },
      );
    }

    if (batch.kind === "expenses") {
      const cats = await tx.select({ id: expenseCategories.id, name: expenseCategories.name }).from(expenseCategories).where(eq(expenseCategories.organizationId, orgId));
      await each(
        batch.rows,
        (r) => `Expense from ${r.vendor}`,
        async (t, r) => {
          let cat = cats.find((c) => c.name.toLowerCase() === r.category.toLowerCase());
          if (!cat) {
            const made = await createExpenseCategory.inTx(quiet(t), { name: r.category });
            cat = { id: made.id, name: r.category };
            cats.push(cat);
          }
          const e = await createExpense.inTx(quiet(t), { vendor: r.vendor, description: r.notes, categoryId: cat.id, amount: dollars(r.amountCents), incurredOn: r.date ?? new Date().toISOString().slice(0, 10) });
          await saveRef(t, orgId, source, "expense", r.ref, e.id);
          return "created";
        },
      );
    }

    if (batch.kind === "pins") {
      await ensureStatuses(tx, orgId);
      const statuses = await tx.select({ id: canvassStatuses.id, key: canvassStatuses.key }).from(canvassStatuses).where(eq(canvassStatuses.organizationId, orgId));
      const fresh = batch.rows.filter((r) => !done.has(r.ref));
      out.matched += batch.rows.length - fresh.length;
      if (fresh.length) {
        const made = await tx
          .insert(canvassPins)
          .values(
            fresh.map((r) => ({
              organizationId: orgId,
              lat: r.lat,
              lng: r.lng,
              address: r.address ?? r.name,
              note: r.address && r.name && r.name !== r.address ? r.name : null,
              statusId: statuses.find((x) => x.key === r.status)?.id ?? null,
              customerId: (r.customerRef && custByRef.get(r.customerRef)) || null,
              createdBy: actor.userId,
            })),
          )
          .returning({ id: canvassPins.id });
        await tx
          .insert(importRefs)
          .values(fresh.map((r, i) => ({ organizationId: orgId, source, kind: "pin", externalId: r.ref, entityId: made[i].id })))
          .onConflictDoNothing();
        out.created += fresh.length;
      }
    }

    return out;
  },
});

/** What earlier imports brought in, for the import page. */
export async function importHistory(actor: Actor) {
  return query(actor, "settings.manage", async (tx) => {
    const rows = await tx
      .select({ source: importRefs.source, kind: importRefs.kind, n: sql<number>`count(*)::int`, last: sql<string>`max(${importRefs.createdAt})` })
      .from(importRefs)
      .where(eq(importRefs.organizationId, actor.organizationId))
      .groupBy(importRefs.source, importRefs.kind);
    return rows;
  });
}
