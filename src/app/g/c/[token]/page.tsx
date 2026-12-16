import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, Download, Truck } from "lucide-react";
import { getGiftByToken } from "@/server/domain/gift-certificates/online";
import { certificateView } from "@/server/domain/gift-certificates/view";
import { CertificatePrintSheet } from "@/components/gift-certificates/print-sheet";
import { Alert } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { PrintNow } from "./print-now";

export const metadata: Metadata = { title: "Your gift certificate", robots: { index: false } };

/** The buyer's (or recipient's) own copy: shows the certificate, a print button and a PDF. Found only by its private link. */
export default async function GiftCopy({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ thanks?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const g = await getGiftByToken(token);
  if (!g) notFound();
  const { cert, org } = g;
  const view = await certificateView(org, cert, { absoluteLogo: false });
  const pending = cert.status === "pending_payment";
  return (
    <div className="mx-auto w-full max-w-3xl print:max-w-none">
      {pending && <meta httpEquiv="refresh" content="4" />}
      <div className="print:hidden">
        <header className="mb-4 text-center">
          <h1 className="text-2xl font-semibold">{org.name}</h1>
        </header>
        {pending ? (
          <Alert tone="info" title="Confirming your payment">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-4" /> This takes a few seconds. This page updates by itself, and your receipt will be emailed to you.
            </span>
          </Alert>
        ) : cert.status === "void" ? (
          <Alert tone="warning" title="This certificate was cancelled">
            Please contact {org.name} if you think that&apos;s a mistake.
          </Alert>
        ) : (
          <>
            {sp.thanks === "1" && (
              <div className="mb-4 rounded-xl border border-border bg-surface p-4 text-center">
                <CheckCircle2 className="mx-auto size-9 text-success" />
                <h2 className="mt-2 text-lg font-semibold">Thank you{cert.purchaserName ? `, ${cert.purchaserName.split(" ")[0]}` : ""}!</h2>
                <p className="mt-1 text-[14px] text-muted-foreground">Your receipt and a printable copy are on their way to {cert.purchaserEmail ?? "your email"}. You can also print it right here.</p>
                {cert.delivery === "shipped" && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-[14px]">
                    <Truck className="size-4" /> A printed copy will be mailed to you.
                  </p>
                )}
              </div>
            )}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[15px] font-semibold">{cert.code}</p>
                <p className="text-[13px] text-muted-foreground">
                  {formatMoney(Math.max(0, (cert.valueCents ?? 0) - cert.usedCents), cert.currency)} left of {formatMoney(cert.valueCents ?? 0, cert.currency)}
                </p>
              </div>
              <div className="flex gap-2">
                <a href={`/g/c/${token}/pdf`} className={buttonVariants({ variant: "secondary" })}>
                  <Download /> PDF
                </a>
                <PrintNow />
              </div>
            </div>
          </>
        )}
      </div>
      {!pending && cert.status !== "void" && <CertificatePrintSheet view={view} />}
      <p className="mt-2 text-center text-[12.5px] text-muted-foreground print:hidden">Tell us the number when you book, or hand the printed copy to your technician.</p>
    </div>
  );
}
