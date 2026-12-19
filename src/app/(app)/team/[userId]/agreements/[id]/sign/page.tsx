import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { getStaffAgreement, waitingForPerson } from "@/server/domain/staff-agreements";
import { AgreementText } from "@/components/crm/agreement-text";
import { PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { InPersonSign } from "./in-person-sign";

export const metadata: Metadata = { title: "Sign in person" };

export default async function SignStaffInPersonPage({ params }: { params: Promise<{ userId: string; id: string }> }) {
  const { userId, id } = await params;
  const actor = await requirePagePermission("team.manage");
  const row = await getStaffAgreement(actor, id);
  if (!row || row.agreement.userId !== userId) notFound();
  if (row.agreement.status === "signed") redirect(`/team/${userId}`);
  const waiting = row.agreement.status === "pending" ? await waitingForPerson(actor, userId) : [];
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Sign in person" description={`Hand this screen to ${row.employee.name}${waiting.some((w) => w.isMinor) ? " and their parent or guardian" : ""}. ${waiting.length > 1 ? `${waiting.length} documents, signed together.` : row.agreement.title + "."}`} />
      {waiting.map((w) => (
        <details key={w.id} open={waiting.length === 1} className="group rounded-lg border border-border bg-surface shadow-sm">
          <summary className="cursor-pointer list-none p-4 text-[15px] font-semibold">{w.title}</summary>
          <div className="border-t border-border p-4 sm:p-8">
            {w.source === "upload" ? (
              <a className={buttonVariants({ variant: "secondary" })} href={`/api/staff-agreements/${w.id}/file`} target="_blank" rel="noreferrer">
                <ExternalLink /> Open the PDF
              </a>
            ) : (
              <AgreementText body={w.body} />
            )}
          </div>
        </details>
      ))}
      {waiting.length ? (
        <InPersonSign userId={userId} id={id} ids={waiting.map((w) => w.id)} name={row.employee.name} minor={waiting.some((w) => w.isMinor)} guardianName={waiting.find((w) => w.guardianName)?.guardianName ?? ""} />
      ) : (
        <p className="text-[14px] text-muted-foreground">This agreement was withdrawn.</p>
      )}
    </div>
  );
}
