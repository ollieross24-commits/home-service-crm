import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { getPublicStaffAgreement } from "@/server/domain/staff-agreements";
import { AgreementText } from "@/components/crm/agreement-text";
import { Alert } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { StaffSign } from "./staff-sign";

export const metadata: Metadata = { title: "Your agreement", robots: { index: false } };

export default async function PublicStaffAgreementPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await getPublicStaffAgreement(token);
  if (!d) notFound();
  const a = d.agreement;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {a.status === "signed" && (
        <Alert tone="success" title="Signed. Thank you.">
          {d.org.name} has your signed copy, and a PDF is on its way to your email.{" "}
          <a className={buttonVariants({ variant: "secondary", size: "sm" }) + " ml-1"} href={`/api/staff-agreements/${token}/pdf`}>
            <Download /> Download PDF
          </a>
        </Alert>
      )}
      {a.status === "void" && <Alert tone="warning">This agreement was withdrawn. Ask {d.org.name} for a new one.</Alert>}
      <div className="rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-8">
        <AgreementText body={a.renderedBody} />
      </div>
      {a.status === "pending" && (
        <StaffSign token={token} name={d.employee.name} minor={a.isMinor} guardianName={a.guardianName ?? ""} />
      )}
      <p className="pb-6 text-center text-[12px] text-subtle-foreground">{d.org.name}</p>
    </div>
  );
}
