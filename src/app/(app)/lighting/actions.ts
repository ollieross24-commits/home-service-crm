"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { claimSatelliteView, deleteMeasurement, estimateFromMeasurement, saveLightingPrices, saveMeasurement } from "@/server/domain/lighting";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { RUN_TYPES } from "@/lib/lighting";
import { parseMoneyToCents } from "@/lib/money";

/** The map layer for one measuring session (satellite while the month's free allowance lasts). */
export async function satelliteAction() {
  await requireActor();
  return claimSatelliteView();
}

export async function saveMeasurementAction(input: unknown) {
  const r = await saveMeasurement(await requireActor(), input as never);
  if (r.ok) revalidatePath("/lighting");
  return r.ok ? { ok: true as const, id: r.data.id } : { ok: false as const, message: r.error.message };
}

export async function estimateFromMeasurementAction(id: string) {
  const r = await estimateFromMeasurement(await requireActor(), { id });
  if (r.ok) revalidatePath("/lighting");
  return r.ok ? { ok: true as const, estimateId: r.data.estimateId } : { ok: false as const, message: r.error.message };
}

export async function deleteMeasurementAction(id: string) {
  const r = await deleteMeasurement(await requireActor(), { id });
  if (r.ok) revalidatePath("/lighting");
  return r.ok ? { ok: true as const } : { ok: false as const, message: r.error.message };
}

/** Prices are typed in dollars per foot; stored in cents. */
export async function saveLightingPricesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const c = (k: string) => parseMoneyToCents(String(fd.get(k) ?? "")) ?? 0;
    const per = (p: string) => Object.fromEntries(RUN_TYPES.map((t) => [t, c(`${p}.${t}`)]));
    const input = {
      seasonal: per("seasonal"),
      permanent: per("permanent"),
      storeyExtraPct: fd.get("storeyExtraPct"),
      steepExtraPct: fd.get("steepExtraPct"),
      wastePct: fd.get("wastePct"),
      minimumCents: c("minimum"),
    };
    return fromResult(await saveLightingPrices(await requireActor(), input as never), "Lighting prices saved", "/lighting/settings");
  });
}
