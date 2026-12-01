import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicPlan } from "@/server/domain/plans";
import { AgreementText } from "@/components/crm/agreement-text";
import { Alert } from "@/components/ui/misc";
import { SignPanel } from "./sign-panel";

export const metadata: Metadata = { title: "Your maintenance plan" };

export default async function PublicPlanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await getPublicPlan(token);
  if (!d || !d.agreement) notFound();
  const signed = d.agreement.status === "signed";
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {signed && <Alert tone="success" title="Signed — you're all set.">{d.org.name} will be in touch before each visit.</Alert>}
      {d.plan.status === "cancelled" && <Alert tone="warning">This plan was cancelled. Contact {d.org.name} if that&apos;s unexpected.</Alert>}
      <div className="rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-8">
        <AgreementText body={d.agreement.renderedBody} />
      </div>
      {!signed && d.plan.status === "pending_signature" && <SignPanel token={token} defaultName={d.customer.displayName} />}
      <p className="pb-6 text-center text-[12px] text-subtle-foreground">{d.org.name}</p>
    </div>
  );
}
