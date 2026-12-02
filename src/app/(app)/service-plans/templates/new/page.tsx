import type { Metadata } from "next";
import { format } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { PageHeader } from "@/components/ui/misc";
import { editorServices } from "../../../estimates/editor-data";
import { PlanEditor } from "../../plan-editor";

export const metadata: Metadata = { title: "New plan template" };

export default async function NewTemplatePage() {
  const actor = await requirePagePermission("service_plans.create");
  const { services, defaultTaxBps } = await editorServices(actor);
  return (
    <>
      <PageHeader
        title="New plan template"
        description="Set it up once, then start any customer's plan from it in a couple of taps."
      />
      <PlanEditor
        mode="template"
        services={services}
        defaultTaxBps={defaultTaxBps}
        initial={{
          customer: null,
          addressId: null,
          name: "",
          description: "",
          frequency: "twice_per_year",
          customEvery: null,
          customUnit: null,
          startDate: format(new Date(), "yyyy-MM-dd"),
          termMonths: 12,
          items: [],
          discountPercent: "",
          billing: "per_visit",
          autoRenew: true,
          renewalNoticeDays: 30,
          notes: "",
        }}
      />
    </>
  );
}
