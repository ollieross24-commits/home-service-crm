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

/**
 * Puts a new lead on the door-knocking map. Uses the lead's own point if it has one, otherwise looks up its address.
 * Safe to run twice: a lead that already has a pin (or a pin on the same spot) is left alone.
 */
export async function pinLead(organizationId: string, leadId: string): Promise<"pinned" | "skipped"> {
  const lead = await withSystemTenant({ organizationId }, async (tx) => {
    const [l] = await tx
      .select({ id: leads.id, line1: leads.addressLine1, city: leads.city, province: leads.province, postalCode: leads.postalCode, lat: leads.lat, lng: leads.lng, orgProvince: organizations.province })
      .from(leads)
      .innerJoin(organizations, eq(organizations.id, leads.organizationId))
      // Deleted or already-converted leads don't need a pin.
      .where(and(eq(leads.id, leadId), eq(leads.organizationId, organizationId), isNull(leads.deletedAt), isNull(leads.convertedAt)));
    if (!l) return null;
    const [pinned] = await tx.select({ id: canvassPins.id }).from(canvassPins).where(and(eq(canvassPins.organizationId, organizationId), eq(canvassPins.leadId, leadId))).limit(1);
    return pinned ? null : l;
  });
  if (!lead) return "skipped";

  let point = lead.lat != null && lead.lng != null ? { lat: lead.lat, lng: lead.lng } : null;
  const address = [lead.line1, lead.city].map((x) => x?.trim()).filter(Boolean).join(", ");
  if (!point) {
    if (!lead.line1?.trim()) return "skipped";
    const near = PROVINCE_CENTRES[lead.province ?? lead.orgProvince ?? "PE"] ?? PROVINCE_CENTRES.PE;
    // Lookup errors throw so the event is retried later; only "nothing found" is final.
    const hits = await geocoder().search([lead.line1, lead.city, lead.province, lead.postalCode].filter(Boolean).join(", "), near);
    const hit = hits.find((h) => km(h, near) <= MAX_KM);
    if (!hit) return "skipped";
    point = { lat: hit.lat, lng: hit.lng };
  }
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
