import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getCustomerProfile } from "@/server/domain/customers";
import { PageHeader } from "@/components/ui/misc";
import { listExpenseCategories } from "@/server/domain/expenses";
import { isoToLocalInput } from "@/lib/tz-input";
import { editorServices } from "../../estimates/editor-data";
import { NewJobEditor } from "../job-editor";
import { schedulingOptions } from "../jobs-data";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<{ customer?: string; start?: string }>;
}) {
  const actor = await requirePagePermission("jobs.create");
  const sp = await searchParams;
  const [{ services, defaultTaxBps }, opts, categories] = await Promise.all([
    editorServices(actor),
    schedulingOptions(actor),
    can(actor, "expenses.create")
      ? listExpenseCategories(actor)
      : Promise.resolve(null),
  ]);
  let customer = null;
  if (sp.customer) {
    const p = await getCustomerProfile(actor, sp.customer).catch(() => null);
    if (p && p.mergedIntoId === null) {
      const a = p.addresses[0];
      customer = {
        id: p.customer.id,
        name: p.customer.displayName,
        email: p.customer.email,
        phone: p.customer.phone,
        address: a ? [a.line1, a.city].filter(Boolean).join(", ") : null,
      };
    }
  }
  return (
    <>
      <PageHeader title="New job" />
      <NewJobEditor
        initialCustomer={customer}
        services={services}
        defaultTaxBps={defaultTaxBps}
        members={opts.members}
        crews={opts.crews}
        indicators={opts.indicators}
        tz={opts.tz}
        interval={opts.interval}
        canSchedule={can(actor, "calendar.schedule")}
        expenseCategories={categories?.map((c) => ({ id: c.id, name: c.name }))}
        initialStart={sp.start ? isoToLocalInput(sp.start, opts.tz) : ""}
      />
    </>
  );
}
