import type { Metadata } from "next";
import { addDays, format } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { getOrganization } from "@/server/domain/organizations";
import { PageHeader } from "@/components/ui/misc";
import { editorServices } from "../../estimates/editor-data";
import { NewInvoiceEditor } from "./new-invoice";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage() {
  const actor = await requirePagePermission("invoices.create");
  const [{ services, defaultTaxBps }, org] = await Promise.all([editorServices(actor), getOrganization(actor)]);
  return (
    <>
      <PageHeader title="New invoice" description="For work not tracked as a job. To bill a job, open the job and choose Create invoice." />
      <NewInvoiceEditor services={services} defaultTaxBps={defaultTaxBps} defaultDue={format(addDays(new Date(), org.settings.invoiceDueDays ?? 14), "yyyy-MM-dd")} />
    </>
  );
}
