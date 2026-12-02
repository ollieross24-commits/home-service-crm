import type { Metadata } from "next";
import { format } from "date-fns";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { getPlanTemplate } from "@/server/domain/plans/templates";
import { PageHeader } from "@/components/ui/misc";
import { centsToInput } from "@/lib/money";
import type { Frequency, Unit } from "@/lib/plan-schedule";
import { editorServices } from "../../../estimates/editor-data";
import { PlanEditor } from "../../plan-editor";

export const metadata: Metadata = { title: "Edit plan template" };

export default async function EditTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requirePagePermission("service_plans.create");
  const { id } = await params;
  const [t, { services, defaultTaxBps }] = await Promise.all([
    getPlanTemplate(actor, id).catch(() => null),
    editorServices(actor),
  ]);
  if (!t) notFound();
  return (
    <>
      <PageHeader
        title={`Edit ${t.name}`}
        description="Changes apply to plans you start from now on. Existing plans keep their terms."
      />
      <PlanEditor
        mode="template"
        services={services}
        defaultTaxBps={defaultTaxBps}
        initial={{
          id: t.id,
          customer: null,
          addressId: null,
          name: t.name,
          description: t.description ?? "",
          frequency: t.frequency as Frequency,
          customEvery: t.customEvery,
          customUnit: t.customUnit as Unit | null,
          startDate: format(new Date(), "yyyy-MM-dd"),
          termMonths: t.termMonths,
          items: t.items.map((i, n) => ({
            key: `${t.id}-${n}`,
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
          discountPercent: Number(t.discountPercent)
            ? String(t.discountPercent)
            : "",
          billing: t.billing,
          autoRenew: t.autoRenew,
          renewalNoticeDays: t.renewalNoticeDays,
          notes: t.notes ?? "",
        }}
      />
    </>
  );
}
