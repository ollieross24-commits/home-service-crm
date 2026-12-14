import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { getPlan } from "@/server/domain/plans";
import { centsToInput } from "@/lib/money";
import { PageHeader } from "@/components/ui/misc";
import { editorServices } from "../../../estimates/editor-data";
import { PlanEditor } from "../../plan-editor";
import type { Frequency, Unit } from "@/lib/plan-schedule";

export const metadata: Metadata = { title: "Edit service plan" };

export default async function EditPlanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requirePagePermission("service_plans.edit");
  const { id } = await params;
  const d = await getPlan(actor, id).catch(() => null);
  if (!d) notFound();
  if (!["draft", "pending_signature"].includes(d.plan.status))
    redirect(`/service-plans/${id}`);
  const { services, defaultTaxBps } = await editorServices(actor);
  const p = d.plan;
  return (
    <>
      <PageHeader
        title={`Edit plan #${p.number}`}
        description="Saving changes returns the plan to draft; any unsigned agreement is replaced."
      />
      <PlanEditor
        services={services}
        defaultTaxBps={defaultTaxBps}
        initial={{
          id,
          customer: {
            id: d.customer.id,
            name: d.customer.displayName,
            email: d.customer.email,
            phone: d.customer.phone,
            address: d.address
              ? [d.address.line1, d.address.city].filter(Boolean).join(", ")
              : null,
          },
          addressId: p.addressId,
          name: p.name,
          frequency: p.frequency as Frequency,
          customEvery: p.customEvery,
          customUnit: p.customUnit as Unit | null,
          startDate: p.startDate,
          termMonths: p.termMonths,
          items: d.items.map((i) => ({
            key: i.id,
            serviceId: i.serviceId,
            name: i.name,
            description: i.description ?? "",
            quantity: String(i.quantity),
            price: centsToInput(i.unitPriceCents),
            taxRateBps: i.taxRateBps,
            durationMinutes: i.durationMinutes,
            optional: false,
            selected: true,
          })),
          discountPercent: p.discountPercent ? String(p.discountPercent) : "",
          discountType: p.discountType,
          discountAmount: p.discountAmountCents ? centsToInput(p.discountAmountCents) : "",
          visitPrices: Object.fromEntries(Object.entries(p.visitPrices).map(([k, c]) => [k, centsToInput(c)])),
          billing: p.billing,
          autoRenew: p.autoRenew,
          renewalNoticeDays: p.renewalNoticeDays,
          notes: p.notes ?? "",
        }}
      />
    </>
  );
}
