import "server-only";
import { z } from "zod";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { addresses, customers, leads, lightMeasurements, organizations, platformUsage, services } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { optText, uuidOrNull } from "../_core/schemas";
import { createEstimate } from "../estimates";
import { TAX_RATE_BPS } from "@/lib/tax";
import { LIGHT_PRODUCTS, PRODUCT_LABEL, RUN_TYPES, TILES_PER_MAP_VIEW, lightingPrices, priceRuns, type LightingPrices } from "@/lib/lighting";

// ---------- prices ----------

const cents = z.coerce.number().int().min(0).max(10_000_000);
const runPrices = z.object(Object.fromEntries(RUN_TYPES.map((t) => [t, cents])) as Record<(typeof RUN_TYPES)[number], typeof cents>);

export const lightingPricesInput = z.object({
  seasonal: runPrices,
  permanent: runPrices,
  storeyExtraPct: z.coerce.number().min(0).max(300),
  steepExtraPct: z.coerce.number().min(0).max(300),
  wastePct: z.coerce.number().min(0).max(50),
  minimumCents: cents,
});

export async function getLightingPrices(actor: Actor): Promise<LightingPrices> {
  return query(actor, null, async (tx) => pricesIn(tx, actor.organizationId));
}

async function pricesIn(tx: Tx, organizationId: string) {
  const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  return lightingPrices(o?.settings.lighting);
}

export const saveLightingPrices = defineCommand({
  name: "lighting.savePrices",
  permission: "settings.manage",
  input: lightingPricesInput,
  run: async ({ tx, actor }, input) => {
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx.update(organizations).set({ settings: { ...(o?.settings ?? {}), lighting: input } }).where(eq(organizations.id, actor.organizationId));
  },
});

// ---------- measurements ----------

const latLng = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
export const runInput = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(RUN_TYPES),
  points: z.array(latLng).max(200).default([]),
  pitch: z.coerce.number().min(0).max(24).optional(),
  heightFt: z.coerce.number().min(0).max(300).optional(),
  count: z.coerce.number().int().min(1).max(1000).optional(),
  widthFt: z.coerce.number().min(0).max(500).optional(),
  wrap: z.enum(["trunk", "canopy"]).optional(),
  note: z.string().max(200).optional(),
});

export const measurementInput = z.object({
  id: z.uuid().optional(),
  customerId: uuidOrNull,
  leadId: uuidOrNull,
  addressId: uuidOrNull,
  label: z.string().trim().min(1, "Enter the address").max(300),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  product: z.enum(LIGHT_PRODUCTS).default("seasonal"),
  storeys: z.coerce.number().int().min(1).max(6).default(1),
  runs: z.array(runInput).max(200),
  imagery: z.enum(["esri", "street", "photo"]).default("esri"),
  notes: optText(2000),
});

async function assertParties(tx: Tx, orgId: string, input: { customerId?: string | null; leadId?: string | null; addressId?: string | null }) {
  if (input.customerId) {
    const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, orgId)));
    if (!c) throw notFound("Customer");
  }
  if (input.leadId) {
    const [l] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, input.leadId), eq(leads.organizationId, orgId)));
    if (!l) throw notFound("Lead");
  }
  if (input.addressId) {
    const [a] = await tx.select({ customerId: addresses.customerId }).from(addresses).where(and(eq(addresses.id, input.addressId), eq(addresses.organizationId, orgId)));
    if (!a || (input.customerId && a.customerId !== input.customerId)) throw invalid("That address belongs to another customer", { addressId: ["That address belongs to another customer"] });
  }
}

/** Saves the runs and the quote they price to with today's prices. */
export const saveMeasurement = defineCommand({
  name: "lighting.saveMeasurement",
  permission: "estimates.create",
  input: measurementInput,
  run: async ({ tx, actor, emit }, input) => {
    await assertParties(tx, actor.organizationId, input);
    const quote = priceRuns(input.runs, input.product, await pricesIn(tx, actor.organizationId), input.storeys);
    const values = {
      customerId: input.customerId,
      leadId: input.leadId,
      addressId: input.addressId,
      label: input.label,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      product: input.product,
      storeys: input.storeys,
      runs: input.runs,
      quote,
      imagery: input.imagery,
      notes: input.notes,
    };
    if (input.id) {
      const [row] = await tx
        .update(lightMeasurements)
        .set(values)
        .where(and(eq(lightMeasurements.id, input.id), eq(lightMeasurements.organizationId, actor.organizationId), isNull(lightMeasurements.deletedAt)))
        .returning({ id: lightMeasurements.id });
      if (!row) throw notFound("Measurement");
      return { id: row.id, quote };
    }
    const [row] = await tx.insert(lightMeasurements).values({ organizationId: actor.organizationId, createdBy: actor.userId ?? null, ...values }).returning({ id: lightMeasurements.id });
    await emit({ type: "lighting.measured", entityType: "light_measurement", entityId: row.id, payload: { feet: quote.feet } });
    return { id: row.id, quote };
  },
});

export async function listMeasurements(actor: Actor, opts: { customerId?: string } = {}) {
  return query(actor, "estimates.view", (tx) =>
    tx
      .select({
        id: lightMeasurements.id,
        label: lightMeasurements.label,
        product: lightMeasurements.product,
        quote: lightMeasurements.quote,
        estimateId: lightMeasurements.estimateId,
        createdAt: lightMeasurements.createdAt,
        customerId: lightMeasurements.customerId,
        customerName: customers.displayName,
        leadName: leads.displayName,
      })
      .from(lightMeasurements)
      .leftJoin(customers, eq(customers.id, lightMeasurements.customerId))
      .leftJoin(leads, eq(leads.id, lightMeasurements.leadId))
      .where(and(eq(lightMeasurements.organizationId, actor.organizationId), isNull(lightMeasurements.deletedAt), opts.customerId ? eq(lightMeasurements.customerId, opts.customerId) : undefined))
      .orderBy(desc(lightMeasurements.createdAt))
      .limit(200),
  );
}

export async function getMeasurement(actor: Actor, id: string) {
  return query(actor, "estimates.view", async (tx) => {
    const [m] = await tx
      .select()
      .from(lightMeasurements)
      .where(and(eq(lightMeasurements.id, id), eq(lightMeasurements.organizationId, actor.organizationId), isNull(lightMeasurements.deletedAt)));
    if (!m) throw notFound("Measurement");
    return m;
  });
}

export const deleteMeasurement = defineCommand({
  name: "lighting.deleteMeasurement",
  permission: "estimates.create",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.update(lightMeasurements).set({ deletedAt: new Date() }).where(and(eq(lightMeasurements.id, input.id), eq(lightMeasurements.organizationId, actor.organizationId)));
  },
});

/**
 * Turns a measurement into a draft estimate: one line per run type (feet × price per foot), plus a top-up line when
 * the job is under the minimum. Re-prices with today's prices first, so the quote matches the price list.
 */
export const estimateFromMeasurement = defineCommand({
  name: "lighting.estimateFromMeasurement",
  permission: "estimates.create",
  input: z.object({ id: z.uuid() }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [m] = await tx.select().from(lightMeasurements).where(and(eq(lightMeasurements.id, input.id), eq(lightMeasurements.organizationId, actor.organizationId), isNull(lightMeasurements.deletedAt)));
    if (!m) throw notFound("Measurement");
    if (!m.customerId && !m.leadId) throw precondition("Choose a customer or lead for this measurement first.");
    const product = m.product === "permanent" ? "permanent" : "seasonal";
    const quote = priceRuns(m.runs, product, await pricesIn(tx, actor.organizationId), m.storeys);
    if (!quote.lines.length) throw precondition("Draw at least one run of lights first.");
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const taxRateBps = o?.settings.chargeTax === false ? null : TAX_RATE_BPS;
    const serviceName = product === "permanent" ? "Permanent Lighting Install" : "Christmas Lights";
    const [svc] = await tx.select({ id: services.id }).from(services).where(and(eq(services.organizationId, actor.organizationId), eq(services.name, serviceName)));
    const items: { serviceId: string | null; name: string; description: string | null; quantity: number; unitPriceCents: number; taxRateBps: number | null }[] = quote.lines.map((l) => ({
      serviceId: svc?.id ?? null,
      name: `${PRODUCT_LABEL[product]}: ${l.label.toLowerCase()}`,
      description: l.unit === "ft" ? `${l.amount} ft measured from the satellite map` : null,
      quantity: l.amount,
      unitPriceCents: l.unitCents,
      taxRateBps,
    }));
    if (quote.minimumTopUpCents > 0) items.push({ serviceId: null, name: "Minimum job charge", description: null, quantity: 1, unitPriceCents: quote.minimumTopUpCents, taxRateBps });
    const est = await createEstimate.inTx(ctx, {
      customerId: m.customerId,
      leadId: m.leadId,
      addressId: m.addressId,
      title: `${PRODUCT_LABEL[product]} for ${m.label}`,
      items,
    });
    await tx.update(lightMeasurements).set({ estimateId: est.id, quote }).where(eq(lightMeasurements.id, m.id));
    return { estimateId: est.id };
  },
});

// ---------- satellite imagery ----------

export type ImagerySource =
  | { mode: "esri"; url: string; attribution: string }
  | { mode: "street"; url: string; attribution: string; reason: "not_configured" | "monthly_limit" };

const STREET = { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: "&copy; OpenStreetMap contributors" };

/** Tiles allowed a month before the satellite view switches off: 90% of Esri's 2 million free tiles unless set. */
export const esriMonthlyTileCap = () => Number(process.env.ESRI_MONTHLY_TILE_CAP ?? 1_800_000);

/**
 * Hands out the satellite layer for one map view and counts it against the platform's monthly free allowance.
 * Once the month's allowance is used, or when no Esri key is set, the street map is returned instead so nobody is
 * ever billed; measuring still works on it (and from the photo).
 */
export async function claimSatelliteView(now = new Date()): Promise<ImagerySource> {
  const key = process.env.ESRI_API_KEY;
  if (!key) return { mode: "street", reason: "not_configured", ...STREET };
  const period = now.toISOString().slice(0, 7);
  const cap = esriMonthlyTileCap();
  const [row] = await systemDb()
    .insert(platformUsage)
    .values({ key: "esri_tiles", period, count: TILES_PER_MAP_VIEW })
    .onConflictDoUpdate({
      target: [platformUsage.key, platformUsage.period],
      set: { count: sql`${platformUsage.count} + ${TILES_PER_MAP_VIEW}`, updatedAt: new Date() },
      setWhere: sql`${platformUsage.count} + ${TILES_PER_MAP_VIEW} <= ${cap}`,
    })
    .returning({ count: platformUsage.count });
  if (!row) {
    console.warn(`[imagery] Esri monthly cap of ${cap} tiles reached for ${period}; serving the street map.`);
    return { mode: "street", reason: "monthly_limit", ...STREET };
  }
  return {
    mode: "esri",
    url: `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(key)}`,
    attribution: "Powered by Esri | Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  };
}

export async function satelliteUsage(now = new Date()) {
  const [row] = await systemDb().select({ count: platformUsage.count }).from(platformUsage).where(and(eq(platformUsage.key, "esri_tiles"), eq(platformUsage.period, now.toISOString().slice(0, 7))));
  return { tiles: row?.count ?? 0, cap: esriMonthlyTileCap() };
}
