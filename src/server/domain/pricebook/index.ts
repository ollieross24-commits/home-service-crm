import "server-only";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { checklistTemplates, jobIndicators, serviceCategories, services, taxRates } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound } from "../_core/errors";
import { boolish, moneyInput, optText, uuidOrNull } from "../_core/schemas";

export async function listServices(actor: Actor, opts: { includeInactive?: boolean } = {}) {
  return query(actor, null, (tx) =>
    tx
      .select({
        id: services.id,
        name: services.name,
        description: services.description,
        unit: services.unit,
        defaultPriceCents: services.defaultPriceCents,
        defaultDurationMinutes: services.defaultDurationMinutes,
        color: services.color,
        taxable: services.taxable,
        taxRateId: services.taxRateId,
        active: services.active,
        categoryId: services.categoryId,
        categoryName: serviceCategories.name,
        sortOrder: services.sortOrder,
      })
      .from(services)
      .leftJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
      .where(and(eq(services.organizationId, actor.organizationId), opts.includeInactive ? undefined : eq(services.active, true)))
      .orderBy(asc(serviceCategories.sortOrder), asc(services.sortOrder), asc(services.name)),
  );
}

export type ServiceRow = Awaited<ReturnType<typeof listServices>>[number];

export async function listCategories(actor: Actor) {
  return query(actor, null, (tx) =>
    tx.select().from(serviceCategories).where(eq(serviceCategories.organizationId, actor.organizationId)).orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.name)),
  );
}

/** Tax rate (bps) that applies to a service: its own rate, else the org default, else none if not taxable. */
export async function resolveServiceTax(actor: Actor) {
  return query(actor, null, async (tx) => {
    const rates = await tx.select().from(taxRates).where(and(eq(taxRates.organizationId, actor.organizationId), eq(taxRates.active, true)));
    const def = rates.find((r) => r.isDefault) ?? rates[0] ?? null;
    const byId = new Map(rates.map((r) => [r.id, r.rateBps]));
    return {
      defaultRateBps: def?.rateBps ?? null,
      rateFor: (svc: { taxable: boolean; taxRateId: string | null }) => (!svc.taxable ? null : svc.taxRateId ? (byId.get(svc.taxRateId) ?? def?.rateBps ?? null) : (def?.rateBps ?? null)),
    };
  });
}

export const upsertService = defineCommand({
  name: "pricebook.upsertService",
  permission: "settings.manage",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, "Enter a name").max(120),
    description: optText(2000),
    categoryId: uuidOrNull,
    unit: z.enum(["flat", "each", "hour", "sqft", "linear_ft", "window", "story"]).default("flat"),
    defaultPrice: moneyInput,
    defaultDurationMinutes: z.coerce.number().int().min(0).max(24 * 60),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
    taxable: boolish.default(true),
    taxRateId: uuidOrNull,
    active: boolish.default(true),
  }),
  run: async ({ tx, actor }, input) => {
    const { id, defaultPrice, ...rest } = input;
    const values = { ...rest, defaultPriceCents: defaultPrice, organizationId: actor.organizationId };
    if (id) {
      const res = await tx.update(services).set(values).where(and(eq(services.id, id), eq(services.organizationId, actor.organizationId))).returning({ id: services.id });
      if (!res.length) throw notFound("Service");
      return { id };
    }
    const [row] = await tx.insert(services).values(values).returning({ id: services.id });
    return row;
  },
});

export const upsertCategory = defineCommand({
  name: "pricebook.upsertCategory",
  permission: "settings.manage",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(80) }),
  run: async ({ tx, actor }, input) => {
    if (input.id) {
      await tx.update(serviceCategories).set({ name: input.name }).where(and(eq(serviceCategories.id, input.id), eq(serviceCategories.organizationId, actor.organizationId)));
      return { id: input.id };
    }
    const [row] = await tx.insert(serviceCategories).values({ organizationId: actor.organizationId, name: input.name }).returning({ id: serviceCategories.id });
    return row;
  },
});

// ---- Checklists & indicators (configurable in settings) ----

export async function listChecklistTemplates(actor: Actor) {
  return query(actor, null, (tx) => tx.select().from(checklistTemplates).where(eq(checklistTemplates.organizationId, actor.organizationId)).orderBy(asc(checklistTemplates.name)));
}

export const upsertChecklistTemplate = defineCommand({
  name: "pricebook.upsertChecklist",
  permission: "settings.manage",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(80),
    items: z.array(z.string().trim().min(1).max(200)).min(1, "Add at least one item").max(50),
    serviceId: uuidOrNull,
    active: boolish.default(true),
  }),
  run: async ({ tx, actor }, input) => {
    const { id, ...v } = input;
    if (id) {
      await tx.update(checklistTemplates).set(v).where(and(eq(checklistTemplates.id, id), eq(checklistTemplates.organizationId, actor.organizationId)));
      return { id };
    }
    const [row] = await tx.insert(checklistTemplates).values({ ...v, organizationId: actor.organizationId }).returning({ id: checklistTemplates.id });
    return row;
  },
});

export async function listJobIndicators(actor: Actor) {
  return query(actor, null, (tx) => tx.select().from(jobIndicators).where(eq(jobIndicators.organizationId, actor.organizationId)).orderBy(asc(jobIndicators.sortOrder)));
}

export const upsertJobIndicator = defineCommand({
  name: "pricebook.upsertIndicator",
  permission: "settings.manage",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), active: boolish.default(true) }),
  run: async ({ tx, actor }, input) => {
    const { id, ...v } = input;
    if (id) {
      await tx.update(jobIndicators).set(v).where(and(eq(jobIndicators.id, id), eq(jobIndicators.organizationId, actor.organizationId)));
      return { id };
    }
    const [row] = await tx.insert(jobIndicators).values({ ...v, organizationId: actor.organizationId }).returning({ id: jobIndicators.id });
    return row;
  },
});
