import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withSystemTenant } from "@/server/db/client";
import { canvassPins, canvassStatuses, leads, organizations } from "@/server/db/schema";
import { PROVINCE_CENTRES, geocoder } from "@/server/integrations/geocoding";
import { ensureStatuses } from "./index";

/** About 15 m: a lead made from a door already has its own pin there. */
const SAME_SPOT_DEG = 0.00015;
/** A match further than this from the lead's province (or the business) is someone else's "12 Main St". */
const MAX_KM = 150;

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

type LeadPlace = { line1: string | null; city: string | null; province: string | null; postalCode: string | null; lat: number | null; lng: number | null; orgProvince: string | null };

const addressText = (l: LeadPlace) => [l.line1, l.city].map((x) => x?.trim()).filter(Boolean).join(", ");

/** The lead's own point if it has one, otherwise its address looked up near home. Lookup errors throw (so it's retried). */
async function locate(lead: LeadPlace): Promise<{ lat: number; lng: number } | null> {
  if (lead.lat != null && lead.lng != null) return { lat: lead.lat, lng: lead.lng };
  if (!lead.line1?.trim()) return null;
  const near = PROVINCE_CENTRES[lead.province ?? lead.orgProvince ?? "PE"] ?? PROVINCE_CENTRES.PE;
  const hits = await geocoder().search([lead.line1, lead.city, lead.province, lead.postalCode].filter(Boolean).join(", "), near);
  const hit = hits.find((h) => km(h, near) <= MAX_KM);
  return hit ? { lat: hit.lat, lng: hit.lng } : null;
}

const leadPlaceCols = { line1: leads.addressLine1, city: leads.city, province: leads.province, postalCode: leads.postalCode, lat: leads.lat, lng: leads.lng, orgProvince: organizations.province };

/**
 * Puts a new lead on the door-knocking map. Uses the lead's own point if it has one, otherwise looks up its address.
 * Safe to run twice: a lead that already has a pin (or a pin on the same spot) is left alone.
 */
export async function pinLead(organizationId: string, leadId: string): Promise<"pinned" | "skipped"> {
  const lead = await withSystemTenant({ organizationId }, async (tx) => {
    const [l] = await tx
      .select({ id: leads.id, ...leadPlaceCols })
      .from(leads)
      .innerJoin(organizations, eq(organizations.id, leads.organizationId))
      // Deleted or already-converted leads don't need a pin.
      .where(and(eq(leads.id, leadId), eq(leads.organizationId, organizationId), isNull(leads.deletedAt), isNull(leads.convertedAt)));
    if (!l) return null;
    const [pinned] = await tx.select({ id: canvassPins.id }).from(canvassPins).where(and(eq(canvassPins.organizationId, organizationId), eq(canvassPins.leadId, leadId))).limit(1);
    return pinned ? null : l;
  });
  if (!lead) return "skipped";

  const address = addressText(lead);
  const point = await locate(lead);
  if (!point) return "skipped";
  const p = point;

  return withSystemTenant({ organizationId }, async (tx) => {
    // Re-check inside the write, in case two runs overlap.
    const [taken] = await tx
      .select({ id: canvassPins.id })
      .from(canvassPins)
      .where(
        and(
          eq(canvassPins.organizationId, organizationId),
          sql`(${canvassPins.leadId} = ${leadId} or (abs(${canvassPins.lat} - ${p.lat}) < ${SAME_SPOT_DEG} and abs(${canvassPins.lng} - ${p.lng}) < ${SAME_SPOT_DEG}))`,
        ),
      )
      .limit(1);
    if (taken) {
      await tx.update(canvassPins).set({ leadId }).where(and(eq(canvassPins.id, taken.id), sql`${canvassPins.leadId} is null`));
      return "skipped" as const;
    }
    await ensureStatuses(tx, organizationId);
    const [status] = await tx.select({ id: canvassStatuses.id }).from(canvassStatuses).where(and(eq(canvassStatuses.organizationId, organizationId), eq(canvassStatuses.key, "lead")));
    await tx.insert(canvassPins).values({ organizationId, lat: p.lat, lng: p.lng, address: address || null, statusId: status?.id ?? null, leadId });
    if (lead.lat == null || lead.lng == null) await tx.update(leads).set({ lat: p.lat, lng: p.lng }).where(eq(leads.id, leadId));
    return "pinned" as const;
  });
}

/**
 * After a lead's address is edited: move its pin (door pins too) to the new address so the map always matches.
 * No pin yet: makes one. Address removed: a "New lead" pin goes away; a rep's door pin stays where they knocked.
 */
export async function syncLeadPin(organizationId: string, leadId: string): Promise<"moved" | "pinned" | "removed" | "skipped"> {
  const found = await withSystemTenant({ organizationId }, async (tx) => {
    const [l] = await tx
      .select({ ...leadPlaceCols })
      .from(leads)
      .innerJoin(organizations, eq(organizations.id, leads.organizationId))
      .where(and(eq(leads.id, leadId), eq(leads.organizationId, organizationId), isNull(leads.deletedAt)));
    if (!l) return null;
    const [pin] = await tx
      .select({ id: canvassPins.id, lat: canvassPins.lat, lng: canvassPins.lng, address: canvassPins.address, statusKey: canvassStatuses.key })
      .from(canvassPins)
      .leftJoin(canvassStatuses, eq(canvassStatuses.id, canvassPins.statusId))
      .where(and(eq(canvassPins.organizationId, organizationId), eq(canvassPins.leadId, leadId)))
      .limit(1);
    return { lead: l, pin: pin ?? null };
  });
  if (!found) return "skipped";
  const { lead, pin } = found;
  if (!pin) return (await pinLead(organizationId, leadId)) === "pinned" ? "pinned" : "skipped";

  if (!lead.line1?.trim()) {
    if (pin.statusKey !== "lead") return "skipped";
    await withSystemTenant({ organizationId }, (tx) => tx.delete(canvassPins).where(eq(canvassPins.id, pin.id)));
    return "removed";
  }
  const point = await locate(lead);
  const address = addressText(lead);
  if (!point) {
    // Couldn't place the new address: at least don't show the old one.
    if (pin.address !== address) await withSystemTenant({ organizationId }, (tx) => tx.update(canvassPins).set({ address }).where(eq(canvassPins.id, pin.id)));
    return "skipped";
  }
  if (pin.lat === point.lat && pin.lng === point.lng && pin.address === address) return "skipped";
  await withSystemTenant({ organizationId }, async (tx) => {
    await tx.update(canvassPins).set({ lat: point.lat, lng: point.lng, address }).where(eq(canvassPins.id, pin.id));
    if (lead.lat == null || lead.lng == null) await tx.update(leads).set({ lat: point.lat, lng: point.lng }).where(eq(leads.id, leadId));
  });
  return "moved";
}
