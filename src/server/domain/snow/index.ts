import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays, addMinutes } from "date-fns";
import { and, asc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { addresses, customers, jobs, organizations, services, snowClients } from "@/server/db/schema";
import { q as qcol } from "@/server/db/qualified";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { moneyInput, optText, uuidOrNull } from "../_core/schemas";
import { createJob } from "../jobs";
import { createInvoice, invoiceJobsInBatch, issueInvoice, sendInvoiceEmail } from "../invoices";
import { TAX_RATE_BPS } from "@/lib/tax";
import { haversineKm, planRoute } from "@/lib/route-plan";
import { hopMinutes, seasonOf, SNOW_JOB_TITLE, SNOW_SERVICE } from "@/lib/snow";
import { isIsoDay } from "@/lib/dates";

/**
 * Snow clearing for walkways. A client is a property on the storm list. Starting a storm run makes one ordinary job
 * per client, in the shortest order, so photos, routes, invoices and the customer's job page all work as they do for
 * any other job. Nothing here messages a customer: invoices are emailed only when the owner ticks the box.
 */

const contract = z.enum(["per_visit", "seasonal"]);

const clientFields = {
  contract,
  price: moneyInput,
  what: optText(500),
  minutes: z.coerce.number().int().min(5, "At least 5 minutes").max(180, "At most 3 hours"),
};

export const addSnowClient = defineCommand({
  name: "snow.addClient",
  permission: "customers.edit",
  input: z.object({ customerId: z.uuid("Choose a customer"), addressId: uuidOrNull, ...clientFields }),
  run: async ({ tx, actor }, v) => {
    const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, v.customerId), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)));
    if (!c) throw notFound("Customer");
    const [addr] = v.addressId
      ? await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.id, v.addressId), eq(addresses.customerId, c.id), isNull(addresses.deletedAt)))
      : await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.customerId, c.id), isNull(addresses.deletedAt))).orderBy(sql`${addresses.isPrimary} desc`).limit(1);
    const [dup] = await tx
      .select({ id: snowClients.id })
      .from(snowClients)
      .where(and(eq(snowClients.organizationId, actor.organizationId), eq(snowClients.customerId, c.id), addr ? eq(snowClients.addressId, addr.id) : isNull(snowClients.addressId), eq(snowClients.active, true)));
    if (dup) throw precondition("That property is already on the snow list.");
    const [row] = await tx
      .insert(snowClients)
      .values({ organizationId: actor.organizationId, customerId: c.id, addressId: addr?.id ?? null, contract: v.contract, priceCents: v.price, what: v.what, minutes: v.minutes })
      .returning({ id: snowClients.id });
    return row;
  },
});

export const updateSnowClient = defineCommand({
  name: "snow.updateClient",
  permission: "customers.edit",
  input: z.object({ id: z.uuid(), ...clientFields, active: z.coerce.boolean().default(true) }),
  run: async ({ tx, actor }, v) => {
    const rows = await tx
      .update(snowClients)
      .set({ contract: v.contract, priceCents: v.price, what: v.what, minutes: v.minutes, active: v.active })
      .where(and(eq(snowClients.id, v.id), eq(snowClients.organizationId, actor.organizationId)))
      .returning({ id: snowClients.id });
    if (!rows.length) throw notFound("Snow client");
    return {};
  },
});

export const removeSnowClient = defineCommand({
  name: "snow.removeClient",
  permission: "customers.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, v) => {
    const rows = await tx.delete(snowClients).where(and(eq(snowClients.id, v.id), eq(snowClients.organizationId, actor.organizationId))).returning({ id: snowClients.id });
    if (!rows.length) throw notFound("Snow client");
    return {};
  },
});

export async function listSnowClients(actor: Actor) {
  return query(actor, "customers.view", (tx) =>
    tx
      .select({
        id: snowClients.id,
        customerId: customers.id,
        name: customers.displayName,
        phone: customers.phone,
        contract: snowClients.contract,
        priceCents: snowClients.priceCents,
        what: snowClients.what,
        minutes: snowClients.minutes,
        billedSeason: snowClients.billedSeason,
        active: snowClients.active,
        line1: addresses.line1,
        city: addresses.city,
        lat: addresses.lat,
        lng: addresses.lng,
      })
      .from(snowClients)
      .innerJoin(customers, eq(customers.id, snowClients.customerId))
      .leftJoin(addresses, eq(addresses.id, snowClients.addressId))
      .where(and(eq(snowClients.organizationId, actor.organizationId), isNull(customers.deletedAt)))
      .orderBy(asc(customers.displayName)),
  );
}

function dayBounds(day: string, tz: string) {
  const [y, m, d] = day.split("-").map(Number);
  const from = new TZDate(y, m - 1, d, tz);
  return { from: new Date(from.getTime()), to: new Date(addDays(from, 1).getTime()), y, m, d };
}

// ---------- Storm run ----------

const runInput = z.object({
  date: z.string().refine(isIsoDay, "Choose a date"),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 07:00"),
  assigneeIds: z.array(z.uuid()).max(20).default([]),
  note: optText(500),
  clientIds: z.array(z.uuid()).max(500).optional(),
});

/**
 * One job per active client, in the shortest order round the properties, in back-to-back slots from the start time.
 * Properties already on that day's run are left alone, so pressing it twice never doubles anything up. The jobs are
 * made one by one through the job command, which does its own permission and scheduling checks.
 */
export async function runSnowRun(actor: Actor, raw: z.input<typeof runInput>) {
  const parsed = runInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? "Check the run details" };
  const v = parsed.data;
  const { tz, rows, doneToday, taxBps, serviceId } = await query(actor, ["jobs.create", "calendar.schedule"], async (tx) => {
    const [o] = await tx.select({ settings: organizations.settings, tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const b = dayBounds(v.date, o.tz);
    const clients = await tx
      .select({
        id: snowClients.id,
        customerId: snowClients.customerId,
        addressId: snowClients.addressId,
        contract: snowClients.contract,
        priceCents: snowClients.priceCents,
        what: snowClients.what,
        minutes: snowClients.minutes,
        lat: addresses.lat,
        lng: addresses.lng,
        name: customers.displayName,
      })
      .from(snowClients)
      .innerJoin(customers, eq(customers.id, snowClients.customerId))
      .leftJoin(addresses, eq(addresses.id, snowClients.addressId))
      .where(and(eq(snowClients.organizationId, actor.organizationId), eq(snowClients.active, true), isNull(customers.deletedAt), v.clientIds?.length ? inArray(snowClients.id, v.clientIds) : undefined))
      .orderBy(asc(customers.displayName));
    const already = await tx
      .select({ customerId: jobs.customerId, addressId: jobs.addressId })
      .from(jobs)
      .where(and(eq(jobs.organizationId, actor.organizationId), eq(jobs.title, SNOW_JOB_TITLE), isNull(jobs.deletedAt), ne(jobs.status, "cancelled"), gte(jobs.startsAt, b.from), lt(jobs.startsAt, b.to)));
    const [svc] = await tx.select({ id: services.id }).from(services).where(and(eq(services.organizationId, actor.organizationId), eq(services.name, SNOW_SERVICE)));
    return { tz: o.tz, rows: clients, doneToday: already, taxBps: o.settings.chargeTax === false ? 0 : TAX_RATE_BPS, serviceId: svc?.id ?? null };
  });
  const have = new Set(doneToday.map((j) => `${j.customerId}|${j.addressId ?? ""}`));
  const todo = rows.filter((c) => !have.has(`${c.customerId}|${c.addressId ?? ""}`));
  const skipped = rows.length - todo.length;
  if (!todo.length) return { ok: true as const, created: 0, skipped, problems: [] as string[] };

  // Properties on the map go in the shortest order; any without a map point follow in name order.
  const located = todo.filter((c) => c.lat != null && c.lng != null).map((c) => ({ ...c, lat: c.lat as number, lng: c.lng as number }));
  const loose = todo.filter((c) => c.lat == null || c.lng == null);
  const ordered = [...planRoute(located).order, ...loose];

  const { y, m, d } = dayBounds(v.date, tz);
  const [hh, mm] = v.startTime.split(":").map(Number);
  let at = new Date(new TZDate(y, m - 1, d, hh, mm, tz).getTime());
  const out = { ok: true as const, created: 0, skipped, problems: [] as string[] };
  let prev: { lat: number; lng: number } | null = null;
  for (const c of ordered) {
    const here = c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : null;
    if (prev && here) at = addMinutes(at, hopMinutes(haversineKm(prev, here) * 1.3));
    const seasonal = c.contract === "seasonal";
    const r = await createJob(actor, {
      customerId: c.customerId,
      addressId: c.addressId,
      title: SNOW_JOB_TITLE,
      items: [{ serviceId, name: seasonal ? "Walkway snow clearing (seasonal contract)" : "Walkway snow clearing", quantity: 1, unitPriceCents: seasonal ? 0 : c.priceCents, taxRateBps: taxBps, durationMinutes: c.minutes }],
      instructions: [c.what, v.note].filter(Boolean).join("\n\n") || null,
      startsAt: at.toISOString(),
      durationMinutes: c.minutes,
      assigneeIds: v.assigneeIds,
      override: true,
    } as never);
    if (r.ok) out.created++;
    else out.problems.push(`${c.name}: ${r.error.message}`);
    at = addMinutes(at, c.minutes);
    prev = here ?? prev;
  }
  return out;
}

// ---------- Board ----------

export async function snowBoard(actor: Actor, day: string) {
  return query(actor, "jobs.view", async (tx) => {
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const b = dayBounds(day, o.tz);
    const photo = (kind: string) => sql<number>`(select count(*) from files f where f.entity_type = 'job' and f.entity_id = ${qcol(jobs.id)} and f.kind = ${kind} and f.deleted_at is null)::int`;
    const rows = await tx
      .select({
        id: jobs.id,
        number: jobs.number,
        status: jobs.status,
        startsAt: jobs.startsAt,
        totalCents: jobs.totalCents,
        token: jobs.confirmationToken,
        customer: customers.displayName,
        phone: customers.phone,
        line1: addresses.line1,
        city: addresses.city,
        before: photo("photo_before"),
        after: photo("photo_after"),
        invoiced: sql<boolean>`exists (select 1 from invoices i where i.job_id = ${qcol(jobs.id)} and i.status <> 'void')`,
      })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .leftJoin(addresses, eq(addresses.id, jobs.addressId))
      .where(and(eq(jobs.organizationId, actor.organizationId), eq(jobs.title, SNOW_JOB_TITLE), isNull(jobs.deletedAt), ne(jobs.status, "cancelled"), gte(jobs.startsAt, b.from), lt(jobs.startsAt, b.to)))
      .orderBy(asc(jobs.startsAt), asc(jobs.number));
    return rows;
  });
}

/** Cleared snow visits nobody has invoiced yet, any day, that would be billed now. */
export async function unbilledSnowVisits(actor: Actor) {
  return query(actor, "invoices.create", (tx) =>
    tx
      .select({ id: jobs.id, customerId: jobs.customerId, totalCents: jobs.totalCents })
      .from(jobs)
      .where(
        and(
          eq(jobs.organizationId, actor.organizationId),
          eq(jobs.title, SNOW_JOB_TITLE),
          eq(jobs.status, "completed"),
          isNull(jobs.deletedAt),
          sql`${qcol(jobs.totalCents)} > 0`,
          sql`not exists (select 1 from invoices i where i.job_id = ${qcol(jobs.id)} and i.status <> 'void')`,
        ),
      ),
  );
}

/** How many cleared snow visits would be billed now, and what they come to before tax. */
export async function billableSnow(actor: Actor) {
  const rows = await unbilledSnowVisits(actor);
  return { count: rows.length, totalCents: rows.reduce((s, r) => s + r.totalCents, 0) };
}

/** Invoice every cleared, unbilled snow visit. Emails the invoices only when asked to. */
export async function billSnowVisits(actor: Actor, email: boolean) {
  const rows = await unbilledSnowVisits(actor);
  if (!rows.length) return { created: 0, emailed: 0, problems: [] as string[] };
  return invoiceJobsInBatch(actor, rows.map((r) => r.id), email);
}

/** Bills one seasonal client's fee for the winter that `day` falls in, once. Emails it only when asked to. */
export async function billSeasonFee(actor: Actor, clientId: string, day: string, email: boolean) {
  const season = seasonOf(day);
  const c = await query(actor, "invoices.create", async (tx) => {
    const [row] = await tx
      .select({ id: snowClients.id, customerId: snowClients.customerId, contract: snowClients.contract, priceCents: snowClients.priceCents, billedSeason: snowClients.billedSeason })
      .from(snowClients)
      .where(and(eq(snowClients.id, clientId), eq(snowClients.organizationId, actor.organizationId)));
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return row ? { ...row, taxBps: o?.settings.chargeTax === false ? 0 : TAX_RATE_BPS } : null;
  });
  if (!c) return { ok: false as const, message: "Snow client not found" };
  if (c.contract !== "seasonal") return { ok: false as const, message: "Only seasonal clients have a season fee." };
  if (c.priceCents <= 0) return { ok: false as const, message: "Set the seasonal fee first." };
  if (c.billedSeason === season) return { ok: false as const, message: `The ${season} season is already billed.` };
  const inv = await createInvoice(actor, {
    customerId: c.customerId,
    items: [{ name: `Seasonal walkway snow clearing, winter ${season}`, quantity: 1, unitPriceCents: c.priceCents, taxRateBps: c.taxBps }],
  } as never);
  if (!inv.ok) return { ok: false as const, message: inv.error.message };
  await query(actor, "invoices.create", (tx) => tx.update(snowClients).set({ billedSeason: season }).where(eq(snowClients.id, c.id)));
  let emailed = false;
  if (email) {
    const s = await sendInvoiceEmail(actor, inv.data.id);
    emailed = s.ok;
  } else {
    await issueInvoice(actor, { id: inv.data.id });
  }
  return { ok: true as const, season, emailed };
}
