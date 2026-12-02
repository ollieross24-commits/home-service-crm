import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { unbilledJobs } from "@/server/domain/invoices";
import { PageHeader } from "@/components/ui/misc";
import { fmtTz } from "@/lib/tz-input";
import { BatchForm } from "./batch-form";

export const metadata: Metadata = { title: "Invoice finished jobs" };

export default async function BatchInvoicePage() {
  const actor = await requirePagePermission("invoices.create");
  const rows = await unbilledJobs(actor);
  return (
    <>
      <Link
        href="/invoices"
        className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden /> Invoices
      </Link>
      <PageHeader
        title="Invoice finished jobs"
        description="Every completed job that hasn't been billed. Pick the ones to invoice and they're created in one go."
      />
      <BatchForm
        rows={rows.map((r) => ({
          id: r.id,
          number: r.number,
          title: r.title,
          totalCents: r.totalCents,
          customer: r.customer,
          hasEmail: !!r.email,
          done: r.completedAt
            ? fmtTz(r.completedAt, actor.timezone, "MMM d")
            : "",
        }))}
      />
    </>
  );
}
