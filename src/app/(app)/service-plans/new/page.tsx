import type { Metadata } from "next";
import { addDays, format } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { getCustomerProfile } from "@/server/domain/customers";
import { PageHeader } from "@/components/ui/misc";
import { editorServices } from "../../estimates/editor-data";
import { PlanEditor, type TemplateOption } from "../plan-editor";
import { listPlanTemplates } from "@/server/domain/plans/templates";
import { centsToInput, formatMoney } from "@/lib/money";
import type { Frequency, Unit } from "@/lib/plan-schedule";

export const metadata: Metadata = { title: "New service plan" };

export default async function NewPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ customer?: string; template?: string }>;
}) {
  const actor = await requirePagePermission("service_plans.create");
  const sp = await searchParams;
  const [{ services, defaultTaxBps }, rows] = await Promise.all([
    editorServices(actor),
    listPlanTemplates(actor),
  ]);
  const templates: TemplateOption[] = rows.map((t) => ({
    id: t.id,
    name: t.name,
    frequency: t.frequency as Frequency,
    customEvery: t.customEvery,
    customUnit: t.customUnit as Unit | null,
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
    discountPercent: Number(t.discountPercent) ? String(t.discountPercent) : "",
    billing: t.billing,
    autoRenew: t.autoRenew,
    renewalNoticeDays: t.renewalNoticeDays,
    notes: t.notes ?? "",
    annualLabel: formatMoney(t.annualCents),
  }));
  const picked = templates.find((t) => t.id === sp.template);
  let customer = null;
  if (sp.customer) {
    const p = await getCustomerProfile(actor, sp.customer).catch(() => null);
    if (p && p.mergedIntoId === null)
      customer = {
        id: p.customer.id,
        name: p.customer.displayName,
        email: p.customer.email,
        phone: p.customer.phone,
        address: p.addresses[0]
          ? [p.addresses[0].line1, p.addresses[0].city]
              .filter(Boolean)
              .join(", ")
          : null,
      };
  }
  return (
    <>
      <PageHeader
        title="New service plan"
        description="A recurring maintenance agreement. Jobs are created automatically as each visit comes due."
      />
      <PlanEditor
        services={services}
        defaultTaxBps={defaultTaxBps}
        templates={templates}
        initial={{
          customer,
          addressId: null,
          name: "",
          frequency: "twice_per_year",
          customEvery: null,
          customUnit: null,
          startDate: format(addDays(new Date(), 14), "yyyy-MM-dd"),
          termMonths: 12,
          items: [],
          discountPercent: "",
          billing: "per_visit",
          autoRenew: true,
          renewalNoticeDays: 30,
          notes: "",
          ...(picked
            ? (({ id: _id, annualLabel: _a, ...rest }) => rest)(picked)
            : {}),
        }}
      />
    </>
  );
}
