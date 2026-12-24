import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HEADLINE } from "@/components/landing/fonts";
import { LearnFrame } from "@/components/learn/frame";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { learnerCertificate } from "@/server/domain/courses/learn";
import { PrintButton } from "../parts";

export const metadata: Metadata = { title: { absolute: "Your certificate" } };

/** A certificate that prints on one landscape page. */
export default async function CertificatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = await learnerCertificate(token);
  if (!c) notFound();
  return (
    <LearnFrame org={c.org}>
      <style>{"@page { size: landscape; margin: 12mm; }"}</style>
      <main className="mx-auto w-full max-w-[1000px] px-5 py-10 sm:px-8 print:max-w-none print:p-0">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4 print:hidden">
          <Link href={`/learn/c/${token}`} className="text-[15px] text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Back to the course
          </Link>
          <PrintButton />
        </div>
        <article className="flex flex-col justify-between border-[6px] border-double border-[var(--page-ink)] p-7 [-webkit-print-color-adjust:exact] [print-color-adjust:exact] sm:aspect-[1.45] sm:p-14 print:aspect-auto print:h-[175mm]">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {c.org.logoUrl && <img src={c.org.logoUrl} alt="" className="size-12 object-contain" />}
            <p className="text-[17px] font-medium">{c.org.name}</p>
          </div>
          <div className="py-12">
            <h1 className={cn(HEADLINE.slab.face, "break-words text-[34px] leading-[1.1] sm:text-[56px]")}>{c.name}</h1>
            <p className="mt-5 text-[18px] text-muted-foreground sm:text-[21px]">finished every lesson of</p>
            <p className={cn(HEADLINE.slab.face, "mt-2 text-balance break-words text-[23px] leading-snug sm:text-[31px]")}>{c.course}</p>
          </div>
          <p className="text-[16px]">{formatInTz(c.completedAt, c.org.timezone, "MMMM d, yyyy")}</p>
        </article>
      </main>
    </LearnFrame>
  );
}
