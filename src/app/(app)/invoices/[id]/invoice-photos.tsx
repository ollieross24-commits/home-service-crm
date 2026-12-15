"use client";
import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { X } from "lucide-react";
import { Select } from "@/components/ui/input";
import { UploadButton } from "@/components/crm/file-upload";
import { BA_LAYOUTS, DEFAULT_BA_LAYOUT } from "@/lib/before-after";
import { deleteInvoicePhotoAction, setInvoiceBeforeAfterAction } from "../actions";

/** Pick the before and after look for this invoice, or leave the photos off it. */
export function InvoicePhotos({ invoiceId, jobId, pairCount, own, ownPhotos, shown, defaultLabel, canEdit }: { invoiceId: string; jobId: string | null; pairCount: number; own: string | null; ownPhotos: { id: string; kind: string }[]; shown: boolean; defaultLabel: string; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const change = (layout: string) =>
    start(async () => {
      const r = await setInvoiceBeforeAfterAction(invoiceId, layout);
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save");
      router.refresh();
    });
  // Photos added here should show on the invoice straight away, even if photos are off by default.
  const added = () =>
    start(async () => {
      if (!shown) await setInvoiceBeforeAfterAction(invoiceId, DEFAULT_BA_LAYOUT);
      router.refresh();
    });
  const remove = (fileId: string) =>
    start(async () => {
      const r = await deleteInvoicePhotoAction(invoiceId, fileId);
      if (!r.ok) toast.error(r.message ?? "Couldn't remove");
      router.refresh();
    });
  return (
    <Card>
      <CardHeader title="Before & after photos" description="From the job's photos, shown on the invoice your customer opens." />
      <CardBody className="space-y-2">
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <UploadButton kind="photo_before" entityType="invoice" entityId={invoiceId} label="Before photos" camera onUploaded={added} />
            <UploadButton kind="photo_after" entityType="invoice" entityId={invoiceId} label="After photos" camera onUploaded={added} />
          </div>
        )}
        {ownPhotos.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {ownPhotos.map((p) => (
              <li key={p.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/files/${p.id}`} alt={p.kind === "photo_before" ? "Before photo" : "After photo"} className="size-16 rounded-md border border-border object-cover" />
                <span className="absolute inset-x-0 bottom-0 rounded-b-md bg-black/60 text-center text-[10px] text-white">{p.kind === "photo_before" ? "Before" : "After"}</span>
                {canEdit && (
                  <button type="button" aria-label="Remove photo" onClick={() => remove(p.id)} className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-surface text-muted-foreground shadow ring-1 ring-border hover:text-foreground">
                    <X className="size-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {pairCount === 0 ? (
          <p className="text-[13.5px] text-muted-foreground">
            Add a before and an after photo{jobId ? " here or on the job" : ""} and they show on the invoice your customer opens. Each before is matched with an after, in order.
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
