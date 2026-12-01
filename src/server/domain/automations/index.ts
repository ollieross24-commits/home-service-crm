import "server-only";
import { z } from "zod";
import { and, asc, desc, eq } from "drizzle-orm";
import { automationRuns, automations } from "@/server/db/schema";
import { ensureAutomations } from "@/server/automations/engine";
import { RECIPE, type RecipeKey } from "@/lib/automation-recipes";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { notFound } from "../_core/errors";

export async function listAutomations(actor: Actor) {
  await ensureAutomations(actor.organizationId);
  return query(actor, "automations.view", (tx) => tx.select().from(automations).where(eq(automations.organizationId, actor.organizationId)).orderBy(asc(automations.createdAt)));
}

export async function listAutomationRuns(actor: Actor, f: { automationId?: string; limit?: number } = {}) {
  return query(actor, "automations.view", (tx) =>
    tx
      .select({ run: automationRuns, recipe: automations.recipe, name: automations.name })
      .from(automationRuns)
      .innerJoin(automations, eq(automations.id, automationRuns.automationId))
      .where(and(eq(automationRuns.organizationId, actor.organizationId), f.automationId ? eq(automationRuns.automationId, f.automationId) : undefined))
      .orderBy(desc(automationRuns.dueAt))
      .limit(f.limit ?? 100),
  );
}

export const updateAutomation = defineCommand({
  name: "automations.update",
  permission: "automations.manage",
  input: z.object({
    id: z.uuid(),
    enabled: z.boolean(),
    /** Hours, always positive in the form; stored negative for "before" recipes. */
    hours: z.coerce.number().min(0).max(24 * 60),
    channel: z.enum(["sms", "email", "sms_then_email"]),
    smsTemplate: z.string().trim().max(600).optional().transform((v) => v || null),
    emailSubject: z.string().trim().max(200).optional().transform((v) => v || null),
    emailTemplate: z.string().trim().max(5000).optional().transform((v) => v || null),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [a] = await tx.select().from(automations).where(and(eq(automations.id, input.id), eq(automations.organizationId, actor.organizationId)));
    if (!a) throw notFound("Automation");
    const recipe = RECIPE[a.recipe as RecipeKey];
    const minutes = Math.round(input.hours * 60) * (recipe.timing === "before" ? -1 : 1);
    await tx.update(automations).set({ enabled: input.enabled, offsetMinutes: minutes, channel: input.channel, smsTemplate: input.smsTemplate, emailSubject: input.emailSubject, emailTemplate: input.emailTemplate }).where(eq(automations.id, a.id));
    // Turning it off cancels anything still waiting.
    if (!input.enabled) await tx.update(automationRuns).set({ status: "cancelled", detail: "Automation was turned off", executedAt: new Date() }).where(and(eq(automationRuns.automationId, a.id), eq(automationRuns.status, "scheduled")));
    await emit({ type: input.enabled ? "automation.enabled" : "automation.disabled", entityType: "automation", entityId: a.id, payload: { recipe: a.recipe } });
  },
});

export const cancelRun = defineCommand({
  name: "automations.cancelRun",
  permission: "automations.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.update(automationRuns).set({ status: "cancelled", detail: `Cancelled by ${actor.userName}`, executedAt: new Date() }).where(and(eq(automationRuns.id, input.id), eq(automationRuns.organizationId, actor.organizationId), eq(automationRuns.status, "scheduled")));
  },
});
