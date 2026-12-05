"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { claimSatelliteView, deleteMeasurement, estimateFromMeasurement, saveLightingPrices, saveMeasurement } from "@/server/domain/lighting";
import { attachMockup, createMockup, deleteMockup, saveMockup, setMockupPhoto } from "@/server/domain/lighting/mockups";
import { createTakedowns, updateInstall } from "@/server/domain/lighting/installs";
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

// ---------- photo mockups ----------

const res = <T extends object>(r: { ok: true; data: T } | { ok: false; error: { message: string } }) => (r.ok ? { ok: true as const, ...r.data } : { ok: false as const, message: r.error.message });

export async function createMockupAction(input: { customerId?: string | null; leadId?: string | null; label: string }) {
  const r = await createMockup(await requireActor(), input);
  if (r.ok) revalidatePath("/lighting");
  return res(r);
}

export async function setMockupPhotoAction(id: string, fileId: string) {
  return res(await setMockupPhoto(await requireActor(), { id, fileId }).then((r) => (r.ok ? { ok: true as const, data: {} } : r)));
}

export async function saveMockupAction(input: { id: string; label?: string; design: unknown; imageFileId?: string | null }) {
  const r = await saveMockup(await requireActor(), input as never);
  if (r.ok) revalidatePath("/lighting");
  return res(r.ok ? { ok: true as const, data: {} } : r);
}

export async function attachMockupAction(id: string, estimateId: string | null) {
  const r = await attachMockup(await requireActor(), { id, estimateId });
  if (r.ok) revalidatePath(`/lighting/mockup/${id}`);
  return res(r.ok ? { ok: true as const, data: {} } : r);
}

export async function deleteMockupAction(id: string) {
  const r = await deleteMockup(await requireActor(), { id });
  if (r.ok) revalidatePath("/lighting");
  return res(r.ok ? { ok: true as const, data: {} } : r);
}

// ---------- installs and takedowns ----------

export async function updateInstallAction(input: unknown) {
  const r = await updateInstall(await requireActor(), input as never);
  if (r.ok) revalidatePath("/lighting/installs");
  return r.ok ? { ok: true as const } : { ok: false as const, message: r.error.message };
}

export async function createTakedownsAction(ids: string[]) {
  const r = await createTakedowns(await requireActor(), { ids });
  if (r.ok) revalidatePath("/lighting/installs");
  return r.ok ? { ok: true as const, made: r.data.made } : { ok: false as const, message: r.error.message };
}
