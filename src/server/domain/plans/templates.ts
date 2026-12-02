import "server-only";
import { z } from "zod";
import { and, asc, eq, isNull } from "drizzle-orm";
import { planTemplates } from "@/server/db/schema";
import { visitsPerYear, type Frequency, type Unit } from "@/lib/plan-schedule";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound } from "../_core/errors";
import { boolish, optText } from "../_core/schemas";
import { lineItemInput, totalsFor } from "../jobs";

/** Ready-made plans with their per-visit and yearly value worked out. */
export async function listPlanTemplates(actor: Actor) {
  return query(actor, "service_plans.view", async (tx) => {
    const rows = await tx
      .select()
      .from(planTemplates)
      .where(
        and(
          eq(planTemplates.organizationId, actor.organizationId),
          isNull(planTemplates.archivedAt),
        ),
      )
      .orderBy(asc(planTemplates.name));
    return rows.map((t) => {
      const totals = totalsFor(
        t.items.map((i) => ({ ...i, optional: false, selected: true })),
        Number(t.discountPercent) > 0
          ? {
              type: "percent",
              bps: Math.round(Number(t.discountPercent) * 100),
            }
          : null,
      );
      const perVisit = totals.subtotalCents - totals.discountCents;
      return {
        ...t,
        perVisitCents: perVisit,
        annualCents: Math.round(
          perVisit *
            visitsPerYear(
              t.frequency as Frequency,
              t.customEvery,
              t.customUnit as Unit | null,
            ),
        ),
      };
    });
  });
}

export async function getPlanTemplate(actor: Actor, id: string) {
  return query(actor, "service_plans.view", async (tx) => {
    const [t] = await tx
      .select()
      .from(planTemplates)
      .where(
        and(
          eq(planTemplates.id, id),
          eq(planTemplates.organizationId, actor.organizationId),
        ),
      );
    if (!t) throw notFound("Template");
    return t;
  });
}

const templateInput = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(2, "Name the template").max(120),
    description: optText(500),
    frequency: z.enum([
      "monthly",
      "biweekly",
      "quarterly",
      "three_per_year",
      "twice_per_year",
      "annually",
      "custom",
    ]),
    customEvery: z.coerce.number().int().min(1).max(365).nullable().optional(),
    customUnit: z.enum(["days", "weeks", "months"]).nullable().optional(),
    termMonths: z.coerce.number().int().min(1).max(60).default(12),
    items: z.array(lineItemInput).min(1, "Add at least one service").max(50),
    discountPercent: z.coerce.number().min(0).max(100).default(0),
    billing: z.enum(["per_visit", "upfront"]).default("per_visit"),
    autoRenew: boolish.default(true),
    renewalNoticeDays: z.coerce.number().int().min(0).max(180).default(30),
    notes: optText(5000),
  })
  .refine((v) => v.frequency !== "custom" || (v.customEvery && v.customUnit), {
    message: "Set how often",
    path: ["customEvery"],
  });

export const savePlanTemplate = defineCommand({
  name: "plans.saveTemplate",
  permission: "service_plans.create",
  input: templateInput,
  run: async ({ tx, actor }, v) => {
    const values = {
      name: v.name,
      description: v.description,
      frequency: v.frequency,
      customEvery: v.frequency === "custom" ? (v.customEvery ?? null) : null,
      customUnit: v.frequency === "custom" ? (v.customUnit ?? null) : null,
      termMonths: v.termMonths,
      items: v.items.map((i) => ({
        serviceId: i.serviceId,
        name: i.name,
        description: i.description,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        taxRateBps: i.taxRateBps,
        durationMinutes: i.durationMinutes,
      })),
      discountPercent: v.discountPercent,
      billing: v.billing,
      autoRenew: v.autoRenew,
      renewalNoticeDays: v.renewalNoticeDays,
      notes: v.notes,
    };
    if (v.id) {
      const [row] = await tx
        .update(planTemplates)
        .set(values)
        .where(
          and(
            eq(planTemplates.id, v.id),
            eq(planTemplates.organizationId, actor.organizationId),
          ),
        )
        .returning({ id: planTemplates.id });
      if (!row) throw notFound("Template");
      return row;
    }
    const [row] = await tx
      .insert(planTemplates)
      .values({ ...values, organizationId: actor.organizationId })
      .returning({ id: planTemplates.id });
    return row;
  },
});

export const archivePlanTemplate = defineCommand({
  name: "plans.archiveTemplate",
  permission: "service_plans.create",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, v) => {
    await tx
      .update(planTemplates)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(planTemplates.id, v.id),
          eq(planTemplates.organizationId, actor.organizationId),
        ),
      );
  },
});
