import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { getEstimate } from "@/server/domain/estimates";
import { DomainError } from "@/server/domain/_core/errors";
import { centsToInput } from "@/lib/money";
import { PageHeader } from "@/components/ui/misc";
import { EstimateEditor } from "../../estimate-editor";
import { editorServices } from "../../editor-data";

export const metadata: Metadata = { title: "Edit estimate" };

export default async function EditEstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("estimates.edit");
  const { id } = await params;
  const e = await getEstimate(actor, id).catch((err) => {
    if (err instanceof DomainError && err.code === "NOT_FOUND") notFound();
    throw err;
  });
  if (!["draft", "sent", "viewed"].includes(e.estimate.status)) redirect(`/estimates/${id}`);
  const { services, defaultTaxBps } = await editorServices(actor);
  const est = e.estimate;
  return (
    <>
      <PageHeader title={`Edit estimate #${est.number}`} />
      <EstimateEditor
        services={services}
        defaultTaxBps={defaultTaxBps}
        initial={{
          id,
          customer: e.customer ? { id: e.customer.id, name: e.customer.displayName, email: e.customer.email, phone: e.customer.phone, address: e.address ? [e.address.line1, e.address.city].filter(Boolean).join(", ") : null } : null,
          lead: e.lead ? { id: e.lead.id, name: e.lead.displayName } : null,
          addressId: est.addressId,
          title: est.title ?? "",
          message: est.message ?? "",
          terms: est.terms ?? "",
          validUntil: est.validUntil ?? "",
          items: e.items.map((i) => ({
            key: i.id,
            serviceId: i.serviceId,
            name: i.name,
            description: i.description ?? "",
            quantity: String(i.quantity),
            price: centsToInput(i.unitPriceCents),
            taxRateBps: i.taxRateBps,
            durationMinutes: i.durationMinutes,
            optional: i.optional,
            selected: i.selected,
          })),
          discount: { type: est.discountType, value: est.discountType === "amount" ? centsToInput(est.discountValue) : est.discountType === "percent" ? String(est.discountValue / 100) : "" },
          allowSelfBooking: est.allowSelfBooking,
          minNoticeHours: est.minNoticeHours,
        }}
      />
    </>
  );
}
