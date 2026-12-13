import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { getStaffAgreement } from "@/server/domain/staff-agreements";
import { AgreementText } from "@/components/crm/agreement-text";
import { PageHeader } from "@/components/ui/misc";
import { InPersonSign } from "./in-person-sign";

export const metadata: Metadata = { title: "Sign in person" };

export default async function SignStaffInPersonPage({ params }: { params: Promise<{ userId: string; id: string }> }) {
  const { userId, id } = await params;
  const actor = await requirePagePermission("team.manage");
  const row = await getStaffAgreement(actor, id);
  if (!row || row.agreement.userId !== userId) notFound();
  if (row.agreement.status === "signed") redirect(`/team/${userId}`);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Sign in person" description={`Hand this screen to ${row.employee.name}${row.agreement.isMinor ? " and their parent or guardian" : ""}. ${row.agreement.title}.`} />
      <div className="rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-8">
        <AgreementText body={row.agreement.renderedBody} />
      </div>
      {row.agreement.status === "pending" ? (
        <InPersonSign userId={userId} id={id} name={row.employee.name} minor={row.agreement.isMinor} guardianName={row.agreement.guardianName ?? ""} />
      ) : (
        <p className="text-[14px] text-muted-foreground">This agreement was withdrawn.</p>
      )}
    </div>
  );
}
