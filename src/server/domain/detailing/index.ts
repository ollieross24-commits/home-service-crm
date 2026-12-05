import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { customerVehicles, customers, organizations, serviceCategories, services } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { optText } from "../_core/schemas";
import { createEstimate } from "../estimates";
import { TAX_RATE_BPS } from "@/lib/tax";
import { EXTRAS, SIZE_LABEL, VEHICLE_SIZES, detailingPrices, guessSize, priceVehicle, vehicleName, type DetailingPrices } from "@/lib/detailing";

// ---------- prices ----------

const cents = z.coerce.number().int().min(0).max(10_000_000);

export const detailingPricesInput = z.object({
  services: z.record(z.uuid(), z.object(Object.fromEntries(VEHICLE_SIZES.map((s) => [s, cents.optional()])) as Record<(typeof VEHICLE_SIZES)[number], z.ZodOptional<typeof cents>>)),
  extras: z.object(Object.fromEntries(EXTRAS.map((e) => [e, cents])) as Record<(typeof EXTRAS)[number], typeof cents>),
});

async function pricesIn(tx: Tx, organizationId: string) {
  const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  return { prices: detailingPrices(o?.settings.detailing), chargeTax: o?.settings.chargeTax !== false };
}

/** The services priced by vehicle size: those in the Car detailing category, else every active service. */
async function detailingServices(tx: Tx, organizationId: string) {
  const cols = { id: services.id, name: services.name, basePriceCents: services.defaultPriceCents };
  const inCat = await tx
    .select(cols)
    .from(services)
    .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
    .where(and(eq(services.organizationId, organizationId), eq(services.active, true), eq(serviceCategories.name, "Car detailing")))
    .orderBy(asc(services.sortOrder), asc(services.name));
  if (inCat.length) return inCat;
  return tx.select(cols).from(services).where(and(eq(services.organizationId, organizationId), eq(services.active, true))).orderBy(asc(services.sortOrder), asc(services.name));
}

export async function getDetailingPricing(actor: Actor): Promise<{ prices: DetailingPrices; services: { id: string; name: string; basePriceCents: number }[] }> {
  return query(actor, null, async (tx) => ({ prices: (await pricesIn(tx, actor.organizationId)).prices, services: await detailingServices(tx, actor.organizationId) }));
}

export const saveDetailingPrices = defineCommand({
  name: "detailing.savePrices",
  permission: "settings.manage",
  input: detailingPricesInput,
  run: async ({ tx, actor }, input) => {
    const ids = Object.keys(input.services);
    if (ids.length) {
      const own = await tx.select({ id: services.id }).from(services).where(and(eq(services.organizationId, actor.organizationId), inArray(services.id, ids)));
      if (own.length !== ids.length) throw notFound("Service");
    }
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx.update(organizations).set({ settings: { ...(o?.settings ?? {}), detailing: input } }).where(eq(organizations.id, actor.organizationId));
  },
});

// ---------- vehicles ----------

export const vehicleInput = z.object({
  id: z.uuid().optional(),
  customerId: z.uuid(),
  year: z.coerce.number().int().min(1900).max(2100).nullable().optional(),
  make: optText(60),
  model: optText(80),
  color: optText(40),
  plate: optText(20),
  /** Left out: guessed from the make and model. */
  size: z.enum(VEHICLE_SIZES).optional(),
  notes: optText(1000),
});

export const saveVehicle = defineCommand({
  name: "detailing.saveVehicle",
  permission: "customers.edit",
  input: vehicleInput,
  run: async ({ tx, actor }, input) => {
    const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId)));
    if (!c) throw notFound("Customer");
    if (!input.make && !input.model) throw precondition("Enter the make or model.");
    const values = {
      customerId: input.customerId,
      year: input.year ?? null,
      make: input.make ?? null,
      model: input.model ?? null,
      color: input.color ?? null,
      plate: input.plate ? input.plate.toUpperCase() : null,
      size: input.size ?? guessSize(input.make, input.model),
      notes: input.notes ?? null,
    };
    if (input.id) {
      const [v] = await tx.update(customerVehicles).set(values).where(and(eq(customerVehicles.id, input.id), eq(customerVehicles.organizationId, actor.organizationId), isNull(customerVehicles.deletedAt))).returning({ id: customerVehicles.id });
      if (!v) throw notFound("Vehicle");
      return { id: v.id, size: values.size };
    }
    const [v] = await tx.insert(customerVehicles).values({ ...values, organizationId: actor.organizationId }).returning({ id: customerVehicles.id });
    return { id: v.id, size: values.size };
  },
});

export const deleteVehicle = defineCommand({
  name: "detailing.deleteVehicle",
  permission: "customers.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    const [v] = await tx.update(customerVehicles).set({ deletedAt: new Date() }).where(and(eq(customerVehicles.id, id), eq(customerVehicles.organizationId, actor.organizationId), isNull(customerVehicles.deletedAt))).returning({ id: customerVehicles.id });
    if (!v) throw notFound("Vehicle");
  },
});

export async function listVehicles(actor: Actor, opts: { customerId?: string } = {}) {
  return query(actor, "customers.view", (tx) =>
    tx
      .select({ vehicle: customerVehicles, customerName: customers.displayName })
      .from(customerVehicles)
      .innerJoin(customers, eq(customers.id, customerVehicles.customerId))
      .where(and(eq(customerVehicles.organizationId, actor.organizationId), isNull(customerVehicles.deletedAt), opts.customerId ? eq(customerVehicles.customerId, opts.customerId) : undefined))
      .orderBy(desc(customerVehicles.createdAt))
      .limit(500),
  );
}

// ---------- quoting a vehicle ----------

export const quoteVehicle = defineCommand({
  name: "detailing.quoteVehicle",
  permission: "estimates.create",
  input: z.object({ vehicleId: z.uuid(), serviceIds: z.array(z.uuid()).min(1, "Pick at least one service").max(20), extras: z.array(z.enum(EXTRAS)).default([]) }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [v] = await tx.select().from(customerVehicles).where(and(eq(customerVehicles.id, input.vehicleId), eq(customerVehicles.organizationId, actor.organizationId), isNull(customerVehicles.deletedAt)));
    if (!v) throw notFound("Vehicle");
    const picked = await tx
      .select({ id: services.id, name: services.name, basePriceCents: services.defaultPriceCents })
      .from(services)
      .where(and(eq(services.organizationId, actor.organizationId), inArray(services.id, input.serviceIds)));
    if (picked.length !== new Set(input.serviceIds).size) throw notFound("Service");
    const { prices, chargeTax } = await pricesIn(tx, actor.organizationId);
    const size = (VEHICLE_SIZES as readonly string[]).includes(v.size) ? (v.size as (typeof VEHICLE_SIZES)[number]) : "car";
    const q = priceVehicle(prices, picked, size, input.extras);
    const name = vehicleName(v);
    const est = await createEstimate.inTx(ctx, {
      customerId: v.customerId,
      title: `Detail: ${name}`,
      items: q.lines.map((l) => ({ serviceId: l.serviceId, name: l.name, description: l.serviceId ? `${name}: ${SIZE_LABEL[size].toLowerCase()}` : null, quantity: 1, unitPriceCents: l.unitCents, taxRateBps: chargeTax ? TAX_RATE_BPS : null })),
    });
    return { estimateId: est.id, totalCents: q.totalCents };
  },
});
