"use server";
import { placeAt } from "@/server/integrations/geocoding";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { areaAudience, deletePin, deleteTerritory, dropPin, leadFromPin, logVisit, markTerritoryWorked, pinHistory, saveTerritory, setRevisit, shareLocation, startKnocking, stopKnocking, stopSharingLocation, textArea, updatePin } from "@/server/domain/canvassing";
import { fromResult } from "@/server/actions/run";

const done = <T,>(r: Parameters<typeof fromResult>[0], msg?: string) => {
  revalidatePath("/canvassing");
  return fromResult(r, msg) as ReturnType<typeof fromResult> & { data?: T };
};

export type RevisitInput = { at: string; userId?: string | null; remind: "day_before" | "morning" } | null;

export async function dropPinAction(input: { lat: number; lng: number; statusId: string; address?: string; note?: string; revisit?: RevisitInput }) {
  const actor = await requireActor();
  // Tapped "Not home" before the street address came back: look it up here so the door still gets one.
  let address = input.address?.trim();
  if (!address) {
    const p = await placeAt(Number(input.lat), Number(input.lng));
    address = p?.line1 ? [p.line1, p.city].filter(Boolean).join(", ") : undefined;
  }
  return done<{ id: string }>(await dropPin(actor, { ...input, address }), "Door saved");
}
export async function logVisitAction(input: { pinId: string; statusId: string; note?: string; lat?: number | null; lng?: number | null; revisit?: RevisitInput }) {
  return done(await logVisit(await requireActor(), input), "Visit logged");
}
export async function setRevisitAction(pinId: string, revisit: RevisitInput) {
  return done(await setRevisit(await requireActor(), { pinId, revisit }), revisit ? "Come-back saved" : "Come-back cleared");
}
export async function updatePinAction(input: { pinId: string; address?: string; note?: string }) {
  return done(await updatePin(await requireActor(), input), "Saved");
}
export async function deletePinAction(pinId: string) {
  return done(await deletePin(await requireActor(), { pinId }), "Door removed");
}
export async function leadFromPinAction(input: { pinId: string; firstName?: string; lastName?: string; phone?: string; email?: string; note?: string }) {
  return done<{ id: string; existing: boolean }>(await leadFromPin(await requireActor(), input), "Lead created");
}
export async function historyAction(pinId: string) {
  const rows = await pinHistory(await requireActor(), pinId);
  return rows.map((r) => ({ id: r.v.id, name: r.name ?? "—", status: r.status ?? "—", color: r.color ?? "#999", note: r.v.note, at: r.v.createdAt.toISOString() }));
}
export async function saveTerritoryAction(input: { id?: string; name: string; color: string; polygon: [number, number][]; assignedTo?: string | null }) {
  return done(await saveTerritory(await requireActor(), input), "Territory saved");
}
export async function deleteTerritoryAction(id: string) {
  return done(await deleteTerritory(await requireActor(), { id }), "Territory deleted");
}
export async function shareLocationAction(lat: number, lng: number, accuracy: number | null) {
  const r = await shareLocation(await requireActor(), { lat, lng, accuracy });
  return r.ok;
}
export async function stopSharingAction() {
  await stopSharingLocation(await requireActor(), {});
}
export async function markWorkedAction(id: string) {
  return done(await markTerritoryWorked(await requireActor(), { id }), "Marked worked today");
}
export async function startKnockingAction(input: { plannedMinutes: number | null; lat: number | null; lng: number | null }) {
  return done(await startKnocking(await requireActor(), input), "Knocking. Every door you log counts.");
}
export async function stopKnockingAction(input: { lat: number | null; lng: number | null }) {
  return done(await stopKnocking(await requireActor(), input), "Session saved");
}
export async function areaAudienceAction(polygon: [number, number][]) {
  try {
    return { ok: true as const, ...(await areaAudience(await requireActor(), polygon)) };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "Couldn't count that area" };
  }
}
export async function textAreaAction(polygon: [number, number][], body: string) {
  const r = await textArea(await requireActor(), { polygon, body });
  revalidatePath("/inbox");
  return r;
}
