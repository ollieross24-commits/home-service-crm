"use client";
import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { BA_LAYOUTS } from "@/lib/before-after";
import { setInvoiceBeforeAfterAction } from "../actions";

/** Pick the before and after look for this invoice, or leave the photos off it. */
export function InvoicePhotos({ invoiceId, jobId, pairCount, own, defaultLabel, canEdit }: { invoiceId: string; jobId: string | null; pairCount: number; own: string | null; defaultLabel: string; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const change = (layout: string) =>
    start(async () => {
      const r = await setInvoiceBeforeAfterAction(invoiceId, layout);
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save");
      router.refresh();
    });
  return (
    <Card>
      <CardHeader title="Before & after photos" description="From the job's photos, shown on the invoice your customer opens." />
      <CardBody className="space-y-2">
        {pairCount === 0 ? (
          <p className="text-[13.5px] text-muted-foreground">
            {jobId ? (
              <>
                Add a before and an after photo on the{" "}
                <Link href={`/jobs/${jobId}`} className="text-primary hover:underline">
                  job
                </Link>{" "}
                and they can go here.
              </>
            ) : (
              "This invoice isn't tied to a job, so there are no job photos to show."
            )}
          </p>
        ) : (
          <>
            <label className="block text-[12.5px] text-muted-foreground">
              Look for this invoice
              <Select value={own ?? ""} disabled={!canEdit || pending} onChange={(e) => change(e.target.value)} className="mt-1">
                <option value="">Follow my default ({defaultLabel})</option>
                <option value="none">No photos</option>
                {BA_LAYOUTS.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </label>
            <p className="text-[12.5px] text-muted-foreground">
              {pairCount === 1 ? "1 before and after pair." : `${pairCount} before and after pairs.`} Pick your default look in{" "}
              <Link href="/settings/documents" className="text-primary hover:underline">
                Invoices &amp; estimates
              </Link>
              .
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}
