import "server-only";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { customFieldDefinitions } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid } from "../_core/errors";
import { boolish } from "../_core/schemas";
import { slugify } from "@/lib/utils";

export type CustomFieldEntity = "customer" | "lead" | "job";

export async function listCustomFields(actor: Actor, entity: CustomFieldEntity, includeInactive = false) {
  return query(actor, null, (tx) =>
    tx
      .select()
      .from(customFieldDefinitions)
      .where(and(eq(customFieldDefinitions.organizationId, actor.organizationId), eq(customFieldDefinitions.entity, entity), includeInactive ? undefined : eq(customFieldDefinitions.active, true)))
      .orderBy(asc(customFieldDefinitions.sortOrder), asc(customFieldDefinitions.label)),
  );
}

/** Validate & coerce submitted custom field values against the org's definitions. Unknown keys are dropped. */
export async function validateCustomFields(tx: Tx, organizationId: string, entity: CustomFieldEntity, values: Record<string, unknown> | undefined) {
  const defs = await tx
    .select()
    .from(customFieldDefinitions)
    .where(and(eq(customFieldDefinitions.organizationId, organizationId), eq(customFieldDefinitions.entity, entity), eq(customFieldDefinitions.active, true)));
  const out: Record<string, unknown> = {};
  const errors: Record<string, string[]> = {};
  for (const d of defs) {
    const raw = values?.[d.key];
    const empty = raw === undefined || raw === null || raw === "";
    if (empty) {
      if (d.required && d.type !== "checkbox") errors[`customFields.${d.key}`] = [`${d.label} is required`];
      continue;
    }
    switch (d.type) {
      case "number": {
        const n = Number(raw);
        if (!Number.isFinite(n)) errors[`customFields.${d.key}`] = ["Enter a number"];
        else out[d.key] = n;
        break;
      }
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) errors[`customFields.${d.key}`] = ["Enter a date"];
        else out[d.key] = String(raw);
        break;
      case "checkbox":
        out[d.key] = raw === true || raw === "on" || raw === "true";
        break;
      case "select":
        if (!d.options.includes(String(raw))) errors[`customFields.${d.key}`] = ["Choose one of the options"];
        else out[d.key] = String(raw);
        break;
      default:
        out[d.key] = String(raw).slice(0, 2000);
    }
  }
  if (Object.keys(errors).length) throw invalid("Please check the highlighted fields.", errors);
  return out;
}

export const upsertCustomField = defineCommand({
  name: "customFields.upsert",
  permission: "settings.manage",
  input: z.object({
    id: z.uuid().optional(),
    entity: z.enum(["customer", "lead", "job"]),
    label: z.string().trim().min(1).max(60),
    type: z.enum(["text", "number", "date", "select", "checkbox"]),
    options: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
    required: boolish.default(false),
    active: boolish.default(true),
  }),
  run: async ({ tx, actor }, input) => {
    if (input.type === "select" && input.options.length === 0) throw invalid("Add at least one option", { options: ["Add at least one option"] });
    if (input.id) {
      await tx
        .update(customFieldDefinitions)
        .set({ label: input.label, type: input.type, options: input.options, required: input.required, active: input.active })
        .where(and(eq(customFieldDefinitions.id, input.id), eq(customFieldDefinitions.organizationId, actor.organizationId)));
      return { id: input.id };
    }
    const key = slugify(input.label).replaceAll("-", "_") || `field_${Date.now()}`;
    const [row] = await tx
      .insert(customFieldDefinitions)
      .values({ organizationId: actor.organizationId, entity: input.entity, key, label: input.label, type: input.type, options: input.options, required: input.required })
      .returning({ id: customFieldDefinitions.id });
    return row;
  },
});
