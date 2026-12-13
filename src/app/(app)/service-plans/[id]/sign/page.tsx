import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { getPlan } from "@/server/domain/plans";
import { AgreementText } from "@/components/crm/agreement-text";
import { PageHeader } from "@/components/ui/misc";
import { PlanInPersonSign } from "./in-person-sign";

export const metadata: Metadata = { title: "Sign in person" };

export default async function SignPlanInPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePagePermission("service_plans.edit");
  const p = await getPlan(actor, id).catch(() => null);
  if (!p) notFound();
  if (p.plan.status === "active") redirect(`/service-plans/${id}`);
  const agr = p.agreements.find((a) => a.agreement.status === "pending")?.agreement;
  if (!agr || p.plan.status !== "pending_signature") redirect(`/service-plans/${id}`);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Sign in person" description={`Hand this screen to ${p.customer.displayName}. ${p.plan.name}.`} />
      <div className="rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-8">
        <AgreementText body={agr.renderedBody} />
      </div>
      <PlanInPersonSign id={id} name={p.customer.displayName} />
    </div>
  );
}
