import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { customers, jobItems, jobs, lightInstalls, organizations, services } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { optText } from "../_core/schemas";
import { createJob } from "../jobs";
import { TAX_RATE_BPS } from "@/lib/tax";
import { INSTALL_SERVICES, LIGHT_OWNERSHIP, TAKEDOWN_SERVICE, installStatus, seasonOf } from "@/lib/lighting";
import { todayIso } from "@/lib/dates";

/**
 * Finds the season's install jobs (jobs with a Christmas Lights or Permanent Lighting Install line) that have no
 * install record yet and records them, carrying last season's storage and details forward for the same customer.
 * Safe to run any number of times.
 */
export const syncInstalls = defineCommand({
  name: "lighting.syncInstalls",
  permission: "jobs.view",
  input: z.object({ season: z.number().int().min(2000).max(2100) }),
  run: async ({ tx, actor }, { season }) => {
    const from = `${season}-07-01T00:00:00Z`;
    const to = `${season + 1}-07-01T00:00:00Z`;
    const rows = await tx
      .selectDistinctOn([jobs.id], { jobId: jobs.id, customerId: jobs.customerId, addressId: jobs.addressId, startsAt: jobs.startsAt, createdAt: jobs.createdAt, service: services.name })
      .from(jobs)
      .innerJoin(jobItems, eq(jobItems.jobId, jobs.id))
      .innerJoin(services, eq(services.id, jobItems.serviceId))
      .leftJoin(lightInstalls, and(eq(lightInstalls.installJobId, jobs.id), isNull(lightInstalls.deletedAt)))
      .where(
        and(
          eq(jobs.organizationId, actor.organizationId),
          inArray(services.name, [INSTALL_SERVICES.seasonal, INSTALL_SERVICES.permanent]),
          sql`${jobs.status} <> 'cancelled'`,
          sql`coalesce(${jobs.startsAt}, ${jobs.createdAt}) >= ${from}::timestamptz and coalesce(${jobs.startsAt}, ${jobs.createdAt}) < ${to}::timestamptz`,
          isNull(lightInstalls.id),
        ),
      );
    let added = 0;
    for (const r of rows) {
      const kind = r.service === INSTALL_SERVICES.permanent ? "permanent" : "seasonal";
      // Same customer last season: same lights, same storage spot.
      const [prev] = await tx
        .select({ ownership: lightInstalls.ownership, storage: lightInstalls.storage, details: lightInstalls.details, feet: lightInstalls.feet })
        .from(lightInstalls)
        .where(and(eq(lightInstalls.customerId, r.customerId), eq(lightInstalls.kind, kind), eq(lightInstalls.season, season - 1), isNull(lightInstalls.deletedAt)))
        .limit(1);
      const day = (r.startsAt ?? r.createdAt).toISOString().slice(0, 10);
      await tx
        .insert(lightInstalls)
        .values({
          organizationId: actor.organizationId,
          customerId: r.customerId,
          addressId: r.addressId,
          kind,
          season,
          installJobId: r.jobId,
          ownership: prev?.ownership ?? "rented",
          storage: prev?.storage ?? null,
          details: prev?.details ?? null,
          feet: prev?.feet ?? null,
          installedOn: kind === "permanent" ? day : null,
        })
        .onConflictDoNothing();
      added++;
    }
    return { added };
  },
});

export async function listInstalls(actor: Actor, season: number) {
  return query(actor, "jobs.view", async (tx) => {
    const rows = await tx
      .select({ install: lightInstalls, customerName: customers.displayName })
      .from(lightInstalls)
      .innerJoin(customers, eq(customers.id, lightInstalls.customerId))
      .where(and(eq(lightInstalls.organizationId, actor.organizationId), isNull(lightInstalls.deletedAt), eq(lightInstalls.season, season)))
      .orderBy(asc(customers.displayName));
    const ids = rows.flatMap((r) => [r.install.installJobId, r.install.takedownJobId]).filter((x): x is string => !!x);
    const js = ids.length ? await tx.select({ id: jobs.id, number: jobs.number, status: jobs.status, startsAt: jobs.startsAt }).from(jobs).where(inArray(jobs.id, ids)) : [];
    const byId = new Map(js.map((j) => [j.id, j]));
    return rows.map((r) => {
      const install = r.install.installJobId ? (byId.get(r.install.installJobId) ?? null) : null;
      const takedown = r.install.takedownJobId ? (byId.get(r.install.takedownJobId) ?? null) : null;
      return { ...r, installJob: install, takedownJob: takedown, status: installStatus(r.install.kind, install, takedown) };
    });
  });
}

/** Permanent systems across all years, for warranty follow-up. */
export async function listPermanentSystems(actor: Actor) {
  return query(actor, "jobs.view", (tx) =>
    tx
      .select({ install: lightInstalls, customerName: customers.displayName })
      .from(lightInstalls)
      .innerJoin(customers, eq(customers.id, lightInstalls.customerId))
      .where(and(eq(lightInstalls.organizationId, actor.organizationId), isNull(lightInstalls.deletedAt), eq(lightInstalls.kind, "permanent")))
      .orderBy(asc(lightInstalls.warrantyUntil)),
  );
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const updateInstall = defineCommand({
  name: "lighting.updateInstall",
  permission: "jobs.edit",
  input: z.object({
    id: z.uuid(),
    ownership: z.enum(LIGHT_OWNERSHIP),
    storage: optText(200),
    details: optText(1000),
    feet: z.coerce.number().int().min(0).max(100000).nullable().optional(),
    installedOn: isoDate.nullable().optional(),
    warrantyUntil: isoDate.nullable().optional(),
    controller: optText(120),
    notes: optText(2000),
  }),
  run: async ({ tx, actor }, input) => {
    const [r] = await tx
      .update(lightInstalls)
      .set({
        ownership: input.ownership,
        storage: input.storage ?? null,
        details: input.details ?? null,
        feet: input.feet ?? null,
        installedOn: input.installedOn ?? null,
        warrantyUntil: input.warrantyUntil ?? null,
        controller: input.controller ?? null,
        notes: input.notes ?? null,
      })
      .where(and(eq(lightInstalls.id, input.id), eq(lightInstalls.organizationId, actor.organizationId), isNull(lightInstalls.deletedAt)))
      .returning({ id: lightInstalls.id });
    if (!r) throw notFound("Install");
  },
});

/**
 * Makes the takedown job for each seasonal install that doesn't have one: same customer and address, the takedown
 * service at its price-book price, unscheduled (or on the given day). Returns how many were made.
 */
export const createTakedowns = defineCommand({
  name: "lighting.createTakedowns",
  permission: "jobs.create",
  input: z.object({ ids: z.array(z.uuid()).min(1).max(500) }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [svc] = await tx.select().from(services).where(and(eq(services.organizationId, actor.organizationId), eq(services.name, TAKEDOWN_SERVICE)));
    if (!svc) throw precondition(`Add a "${TAKEDOWN_SERVICE}" service to the price book first.`);
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const taxRateBps = o?.settings.chargeTax === false || !svc.taxable ? null : TAX_RATE_BPS;
    const rows = await tx
      .select()
      .from(lightInstalls)
      .where(and(eq(lightInstalls.organizationId, actor.organizationId), inArray(lightInstalls.id, input.ids), isNull(lightInstalls.deletedAt)));
    if (rows.length !== new Set(input.ids).size) throw notFound("Install");
    let made = 0;
    for (const r of rows) {
      if (r.kind !== "seasonal" || r.takedownJobId) continue;
      const job = await createJob.inTx(ctx, {
        customerId: r.customerId,
        addressId: r.addressId,
        title: "Christmas light takedown",
        instructions: [r.storage ? `Store in: ${r.storage}` : null, r.ownership === "customer_owned" ? "Customer's own lights: leave them with the customer." : null].filter(Boolean).join("\n") || null,
        items: [{ serviceId: svc.id, name: svc.name, quantity: 1, unitPriceCents: svc.defaultPriceCents, taxRateBps, durationMinutes: svc.defaultDurationMinutes }],
      } as never);
      await tx.update(lightInstalls).set({ takedownJobId: job.id }).where(eq(lightInstalls.id, r.id));
      made++;
    }
    if (!made) throw invalid("Those already have takedown jobs.");
    return { made };
  },
});

/** The season shown first: the current one. */
export const currentSeason = (tz: string) => seasonOf(todayIso(tz));
