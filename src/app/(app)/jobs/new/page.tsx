import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getCustomerProfile } from "@/server/domain/customers";
import { getJob } from "@/server/domain/jobs";
import { centsToInput } from "@/lib/money";
import type { EditorItem } from "@/components/crm/line-items-editor";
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
  searchParams: Promise<{ customer?: string; start?: string; again?: string; minutes?: string; people?: string }>;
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
  // "Book again": start from a past job's services, address and notes for the crew.
  let copy: { number: number; title: string; instructions: string; addressId: string | null; items: EditorItem[] } | null = null;
  if (sp.again && customer) {
    const past = await getJob(actor, sp.again).catch(() => null);
    if (past && past.job.customerId === customer.id) {
      copy = {
        number: past.job.number,
        title: past.job.title ?? "",
        instructions: past.job.instructions ?? "",
        addressId: past.job.addressId,
        items: past.items.map((i) => ({
          key: `again-${i.id}`,
          serviceId: i.serviceId,
          name: i.name,
          description: i.description ?? "",
          quantity: String(i.quantity),
          price: past.showPrices ? centsToInput(i.unitPriceCents) : "",
          taxRateBps: i.taxRateBps,
          durationMinutes: i.durationMinutes,
          optional: false,
          selected: true,
        })),
      };
    }
  }
  // A suggested slot ("On the way") also says how long the visit is and whose route it joins.
  const canSchedule = can(actor, "calendar.schedule");
  const minutes = Number(sp.minutes);
  const initialDuration = canSchedule && Number.isInteger(minutes) && minutes >= 30 && minutes <= 960 && minutes % 30 === 0 ? minutes : undefined;
  const memberIds = new Set(opts.members.map((m) => m.userId));
  const initialAssigneeIds = canSchedule ? [...new Set((sp.people ?? "").split(","))].filter((id) => memberIds.has(id)) : [];
  return (
    <>
      <PageHeader title="New job" description={copy ? `Starting from job #${copy.number}. Change anything before you save.` : undefined} />
      <NewJobEditor
        initialCustomer={customer}
        initialCopy={copy}
        services={services}
        defaultTaxBps={defaultTaxBps}
        members={opts.members}
        crews={opts.crews}
        indicators={opts.indicators}
        tz={opts.tz}
        interval={opts.interval}
        canSchedule={canSchedule}
        expenseCategories={categories?.map((c) => ({ id: c.id, name: c.name }))}
        initialStart={sp.start ? isoToLocalInput(sp.start, opts.tz) : ""}
        initialDuration={initialDuration}
        initialAssigneeIds={initialAssigneeIds}
      />
    </>
  );
}
