"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { deleteZone, importZones, saveBinSettings, saveZone } from "@/server/domain/bins";

const done = (r: { ok: boolean; error?: { message: string } }) => {
  if (r.ok) revalidatePath("/bins/schedule");
  return r.ok ? { ok: true as const } : { ok: false as const, message: r.error!.message };
};

export async function saveZoneAction(input: unknown) {
  const r = await saveZone(await requireActor(), input as never);
  if (r.ok) revalidatePath("/bins/schedule");
  return r.ok ? { ok: true as const, id: r.data.id } : { ok: false as const, message: r.error.message };
}

export async function deleteZoneAction(id: string) {
  return done(await deleteZone(await requireActor(), { id }));
}

/** The file is read in the browser and sent as text (city files are small: a few MB at most). */
export async function importZonesAction(input: { fileName: string; text: string; replace: boolean }) {
  const r = await importZones(await requireActor(), input);
  if (r.ok) revalidatePath("/bins/schedule");
  return r.ok ? { ok: true as const, ...r.data } : { ok: false as const, message: r.error.message };
}

export async function saveBinSettingsAction(cleanOffsetDays: number) {
  return done(await saveBinSettings(await requireActor(), { cleanOffsetDays }));
}
