import type { Metadata } from "next";
import { addDays, format } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { getCustomerProfile } from "@/server/domain/customers";
import { getLead } from "@/server/domain/leads";
import { getOrganization } from "@/server/domain/organizations";
import { PageHeader } from "@/components/ui/misc";
import { EstimateEditor } from "../estimate-editor";
import { editorServices } from "../editor-data";

export const metadata: Metadata = { title: "New estimate" };

export default async function NewEstimatePage({ searchParams }: { searchParams: Promise<{ customer?: string; lead?: string }> }) {
  const actor = await requirePagePermission("estimates.create");
  const sp = await searchParams;
  const [{ services, defaultTaxBps }, org] = await Promise.all([editorServices(actor), getOrganization(actor)]);
  let customer = null;
  let lead = null;
  if (sp.customer) {
    const p = await getCustomerProfile(actor, sp.customer).catch(() => null);
    if (p && p.mergedIntoId === null) {
      const a = p.addresses[0];
      customer = { id: p.customer.id, name: p.customer.displayName, email: p.customer.email, phone: p.customer.phone, address: a ? [a.line1, a.city].filter(Boolean).join(", ") : null };
    }
  } else if (sp.lead) {
    const l = await getLead(actor, sp.lead).catch(() => null);
    if (l) lead = { id: l.lead.id, name: l.lead.displayName };
  }
  return (
    <>
      <PageHeader title="New estimate" />
      <EstimateEditor
        services={services}
        defaultTaxBps={defaultTaxBps}
        initial={{
          customer,
          lead,
          addressId: null,
          title: "",
          message: "",
          terms: org.settings.confirmationTerms ?? "",
          validUntil: format(addDays(new Date(), org.settings.estimateValidDays ?? 30), "yyyy-MM-dd"),
          items: [],
          discount: { type: "none", value: "" },
          allowSelfBooking: true,
          minNoticeHours: org.settings.minBookingNoticeHours ?? 24,
        }}
      />
    </>
  );
}
