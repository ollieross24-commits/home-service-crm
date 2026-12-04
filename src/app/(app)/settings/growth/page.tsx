import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { GrowthPlanEditor } from "./editor";

export const metadata: Metadata = { title: "Growth plan" };

export default async function GrowthPlanPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const [o] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
  const plan = o?.settings.forecastPlan ?? {};
  return <GrowthPlanEditor initial={{ closedMonths: plan.closedMonths ?? [], changes: plan.changes ?? [] }} canEdit={can(actor, "settings.manage")} />;
}
