import type { Metadata } from "next";
import { addDays, format } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { getCustomerProfile } from "@/server/domain/customers";
import { PageHeader } from "@/components/ui/misc";
import { editorServices } from "../../estimates/editor-data";
import { PlanEditor } from "../plan-editor";

export const metadata: Metadata = { title: "New service plan" };

export default async function NewPlanPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const actor = await requirePagePermission("service_plans.create");
  const sp = await searchParams;
  const { services, defaultTaxBps } = await editorServices(actor);
  let customer = null;
  if (sp.customer) {
    const p = await getCustomerProfile(actor, sp.customer).catch(() => null);
    if (p && p.mergedIntoId === null) customer = { id: p.customer.id, name: p.customer.displayName, email: p.customer.email, phone: p.customer.phone, address: p.addresses[0] ? [p.addresses[0].line1, p.addresses[0].city].filter(Boolean).join(", ") : null };
  }
  return (
    <>
      <PageHeader title="New service plan" description="A recurring maintenance agreement. Jobs are created automatically as each visit comes due." />
      <PlanEditor
        services={services}
        defaultTaxBps={defaultTaxBps}
        initial={{ customer, addressId: null, name: "", frequency: "twice_per_year", customEvery: null, customUnit: null, startDate: format(addDays(new Date(), 14), "yyyy-MM-dd"), termMonths: 12, items: [], discountPercent: "", billing: "per_visit", autoRenew: true, renewalNoticeDays: 30, notes: "" }}
      />
    </>
  );
}
