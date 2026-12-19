import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download, ExternalLink } from "lucide-react";
import { getPublicStaffPacket } from "@/server/domain/staff-agreements";
import { AgreementText } from "@/components/crm/agreement-text";
import { Alert } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { StaffSign } from "./staff-sign";

export const metadata: Metadata = { title: "Your agreement", robots: { index: false } };

/** An employee's signing page: this agreement and anything else of theirs still waiting, all signed in one go by printing their name. */
export default async function PublicStaffAgreementPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await getPublicStaffPacket(token);
  if (!d) notFound();
  const a = d.agreement;
  const waiting = d.waiting;
  const many = waiting.length > 1;
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-0 sm:space-y-5">
      {a.status === "signed" && (
        <Alert tone="success" title={waiting.length ? "Signed. One more to go." : "Signed. Thank you."}>
          {d.org.name} has your signed copy, and a PDF is on its way to your email.{" "}
          <a className={buttonVariants({ variant: "secondary", size: "sm" }) + " ml-1"} href={`/api/staff-agreements/${token}/pdf`}>
            <Download /> Download PDF
          </a>
        </Alert>
      )}
      {a.status === "void" && !waiting.length && <Alert tone="warning">This agreement was withdrawn. Ask {d.org.name} for a new one.</Alert>}
      {many && (
        <div className="rounded-lg border border-border bg-surface p-4">
          <h1 className="text-[17px] font-semibold">{waiting.length} documents to sign</h1>
          <p className="mt-0.5 text-[13.5px] text-muted-foreground">Read each one, then print your name once at the bottom to sign them all.</p>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-[14px]">
            {waiting.map((w) => (
              <li key={w.id}>{w.title}</li>
            ))}
          </ol>
        </div>
      )}
      {waiting.map((w) => (
        <details key={w.id} open={!many} className="group rounded-lg border border-border bg-surface shadow-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 text-[15px] font-semibold sm:px-8">
            <span>{w.title}</span>
            <span className="text-[12.5px] font-normal text-muted-foreground group-open:hidden">Tap to read</span>
          </summary>
          <div className="border-t border-border p-4 sm:p-8">
            {w.source === "upload" ? (
              <div className="space-y-3">
                <a className={buttonVariants({ variant: "secondary" })} href={`/api/staff-agreements/${w.publicToken}/file`} target="_blank" rel="noreferrer">
                  <ExternalLink /> Open the PDF
                </a>
                <iframe title={w.title} src={`/api/staff-agreements/${w.publicToken}/file`} className="hidden h-[70vh] w-full rounded-md border border-border sm:block" />
                <p className="text-[12.5px] text-muted-foreground sm:hidden">Open the PDF to read it, then come back to sign below.</p>
              </div>
            ) : (
              <AgreementText body={w.body} />
            )}
          </div>
        </details>
      ))}
      {waiting.length > 0 && (
        <StaffSign token={token} ids={waiting.map((w) => w.id)} name={d.employee.name} minor={waiting.some((w) => w.isMinor)} guardianName={waiting.find((w) => w.guardianName)?.guardianName ?? ""} />
      )}
      <p className="pb-6 text-center text-[12px] text-subtle-foreground">{d.org.name}</p>
    </div>
  );
}
