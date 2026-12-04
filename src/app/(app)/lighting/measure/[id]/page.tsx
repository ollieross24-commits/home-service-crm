import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getLightingPrices, getMeasurement } from "@/server/domain/lighting";
import { PageHeader } from "@/components/ui/misc";
import { homeAreaAction } from "@/app/(app)/crm-actions";
import { query } from "@/server/domain/_core/command";
import { customers, leads } from "@/server/db/schema";
import { MeasureEditor } from "../measure-editor";

export const metadata: Metadata = { title: "Measurement" };

export default async function MeasurementPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("estimates.view");
  const { id } = await params;
  const m = await getMeasurement(actor, id);
  const [prices, home, names] = await Promise.all([
    getLightingPrices(actor),
    homeAreaAction(),
    query(actor, null, async (tx) => ({
      customer: m.customerId ? (await tx.select({ id: customers.id, name: customers.displayName }).from(customers).where(eq(customers.id, m.customerId)))[0] ?? null : null,
      lead: m.leadId ? (await tx.select({ id: leads.id, name: leads.displayName }).from(leads).where(eq(leads.id, m.leadId)))[0] ?? null : null,
    })),
  ]);
  return (
    <>
      <PageHeader title={m.label} description="Trace the roofline on the satellite map. Sloped edges are corrected with the roof pitch." />
      <MeasureEditor
        initial={{ id: m.id, label: m.label, lat: m.lat, lng: m.lng, product: m.product === "permanent" ? "permanent" : "seasonal", storeys: m.storeys, runs: m.runs, customer: names.customer, lead: names.lead, addressId: m.addressId, estimateId: m.estimateId, notes: m.notes }}
        prices={prices}
        home={home}
        canQuote={can(actor, "estimates.create")}
      />
    </>
  );
}
