"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireActor } from "@/server/auth/context";
import { revenuePanel, type Period } from "@/server/domain/dashboard";
import { hideFirstWeek, setRevenueGoal } from "@/server/domain/organizations";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";

const PERIODS = new Set(["day", "week", "month", "year"]);

export async function loadRevenuePanelAction(period: string, offset: number) {
  const actor = await requireActor();
  const [org] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
  return revenuePanel(actor, (PERIODS.has(period) ? period : "month") as Period, offset, org?.settings.monthlyRevenueGoalCents ?? null);
}

export async function setRevenueGoalAction(dollars: number) {
  const r = await setRevenueGoal(await requireActor(), { cents: Math.round((Number(dollars) || 0) * 100) });
  if (!r.ok) return { ok: false as const, message: r.error.message };
  revalidatePath("/dashboard");
  return { ok: true as const };
}

export async function hideFirstWeekAction() {
  const r = await hideFirstWeek(await requireActor(), {});
  if (!r.ok) return { ok: false as const, message: r.error.message };
  revalidatePath("/dashboard");
  return { ok: true as const };
}
