"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { deleteVehicle, quoteVehicle, saveDetailingPrices, saveVehicle } from "@/server/domain/detailing";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { EXTRAS, VEHICLE_SIZES } from "@/lib/detailing";
import { parseMoneyToCents } from "@/lib/money";

/** Prices are typed in dollars; blank sizes are left out so they follow the car price. */
export async function saveDetailingPricesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const c = (k: string) => parseMoneyToCents(String(fd.get(k) ?? "")) ?? 0;
    const ids = [...new Set([...fd.keys()].filter((k) => k.startsWith("svc.")).map((k) => k.split(".")[1]))];
    const services = Object.fromEntries(ids.map((id) => [id, Object.fromEntries(VEHICLE_SIZES.map((s) => [s, c(`svc.${id}.${s}`)]).filter(([, v]) => (v as number) > 0))]));
    const extras = Object.fromEntries(EXTRAS.map((e) => [e, c(`extra.${e}`)]));
    return fromResult(await saveDetailingPrices(await requireActor(), { services, extras } as never), "Detailing prices saved", "/detailing/pricing");
  });
}

export async function saveVehicleAction(input: unknown) {
  const r = await saveVehicle(await requireActor(), input as never);
  if (r.ok) revalidatePath("/detailing");
  return r.ok ? { ok: true as const, id: r.data.id } : { ok: false as const, message: r.error.message };
}

export async function deleteVehicleAction(id: string) {
  const r = await deleteVehicle(await requireActor(), { id });
  if (r.ok) revalidatePath("/detailing");
  return r.ok ? { ok: true as const } : { ok: false as const, message: r.error.message };
}

export async function quoteVehicleAction(input: { vehicleId: string; serviceIds: string[]; extras: string[] }) {
  const r = await quoteVehicle(await requireActor(), input as never);
  return r.ok ? { ok: true as const, estimateId: r.data.estimateId } : { ok: false as const, message: r.error.message };
}
