import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getCustomerProfile } from "@/server/domain/customers";
import { getLead } from "@/server/domain/leads";
import { getLightingPrices } from "@/server/domain/lighting";
import { PageHeader } from "@/components/ui/misc";
import { homeAreaAction } from "@/app/(app)/crm-actions";
import { MeasureEditor, type MeasureInitial } from "../measure-editor";

export const metadata: Metadata = { title: "Measure a house" };

export default async function NewMeasurementPage({ searchParams }: { searchParams: Promise<{ customer?: string; lead?: string }> }) {
  const actor = await requirePagePermission("estimates.create");
  const sp = await searchParams;
  const initial: MeasureInitial = { label: "New measurement", lat: null, lng: null, product: "seasonal", storeys: 1, runs: [], customer: null, lead: null, addressId: null, estimateId: null, notes: null };
  if (sp.customer) {
    const p = await getCustomerProfile(actor, sp.customer).catch(() => null);
    if (p && "customer" in p && p.customer && p.addresses) {
      const a = p.addresses.find((x) => x.isPrimary) ?? p.addresses[0];
      Object.assign(initial, { customer: { id: p.customer.id, name: p.customer.displayName }, addressId: a?.id ?? null, label: a ? [a.line1, a.city].filter(Boolean).join(", ") : p.customer.displayName, lat: a?.lat ?? null, lng: a?.lng ?? null });
    }
  } else if (sp.lead) {
    const l = await getLead(actor, sp.lead).catch(() => null);
    if (l) Object.assign(initial, { lead: { id: l.lead.id, name: l.lead.displayName } });
  }
  const [prices, home] = await Promise.all([getLightingPrices(actor), homeAreaAction()]);
  return (
    <>
      <PageHeader title="Measure a house" description="Trace the roofline on the satellite map. Sloped edges are corrected with the roof pitch." />
      <MeasureEditor initial={initial} prices={prices} home={home} canQuote={can(actor, "estimates.create")} />
    </>
  );
}
