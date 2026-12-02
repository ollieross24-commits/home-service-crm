"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Plus, QrCode, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { archiveTrackingLinkAction, createTrackingLinkAction } from "./actions";

export type TrackedCode = { id: string; name: string; offer: string | null; code: string; url: string; scans: number; leads: number; won: number; revenueCents: number; svg: string; png: string };

/** One QR code per sign or flyer, so you can see which one brings in the work. */
export function TrackedCodes({ codes, canManage, slug }: { codes: TrackedCode[]; canManage: boolean; slug: string }) {
  const [adding, setAdding] = useState(false);
  const router = useRouter();
  const [pending, start] = useTransition();
  const remove = (c: TrackedCode) =>
    start(async () => {
      if (!confirm(`Stop tracking "${c.name}"? Printed codes keep working; they just stop showing here.`)) return;
      const r = await archiveTrackingLinkAction(c.id);
      if (r.ok) toast.success("Removed");
      else toast.error(r.message ?? "Couldn't remove it");
      router.refresh();
    });
  return (
    <Card>
      <CardHeader
        title="QR codes for signs and flyers"
        description="Make a code for each sign, flyer or truck decal. Every scan and every quote request is counted against that code, so you know if the $50-off yard sign is paying for itself."
        actions={
          canManage &&
          !adding && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus /> New code
            </Button>
          )
        }
      />
      {adding && (
        <CardBody className="border-b border-border">
          <ActionForm action={createTrackingLinkAction} onSuccess={() => setAdding(false)} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <TextField name="name" label="Name" required placeholder="$50 off yard sign, Main St" />
            <TextField name="offer" label="Offer on the sign (optional)" placeholder="$50 off your first wash" hint="Shows on the lead so you honour it." />
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <SubmitButton>Create code</SubmitButton>
            </div>
            <FormError />
          </ActionForm>
        </CardBody>
      )}
      {codes.length === 0 ? (
        <EmptyState icon={<QrCode />} title="No tracked codes yet" description="Make your first one for the sign or flyer you're printing next." />
      ) : (
        <ul className="divide-y divide-border">
          {codes.map((c) => (
            <li key={c.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              <div className="size-24 shrink-0 rounded-lg border border-border bg-white p-1.5" role="img" aria-label={`QR code for ${c.name}`} dangerouslySetInnerHTML={{ __html: c.svg }} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">{c.name}</p>
                {c.offer && <p className="text-[13px] text-muted-foreground">Offer: {c.offer}</p>}
                <p className="mt-0.5 truncate text-[12.5px] text-subtle-foreground">{c.url}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <a href={c.png} download={`${slug}-${c.code}.png`} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-[12.5px] font-medium hover:bg-surface-2">
                    <Download className="size-3.5" aria-hidden /> PNG
                  </a>
                  <a href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(c.svg)}`} download={`${slug}-${c.code}.svg`} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-[12.5px] font-medium hover:bg-surface-2">
                    <Download className="size-3.5" aria-hidden /> SVG for print
                  </a>
                  {canManage && (
                    <Button size="sm" variant="ghost" aria-label={`Remove ${c.name}`} disabled={pending} onClick={() => remove(c)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>
              <dl className="grid grid-cols-4 gap-4 text-center sm:w-80">
                <Num label="Scans" value={String(c.scans)} />
                <Num label="Leads" value={String(c.leads)} />
                <Num label="Customers" value={String(c.won)} />
                <Num label="Earned" value={formatMoney(c.revenueCents, "CAD", { compact: true })} />
              </dl>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Num({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dd className="text-[18px] font-semibold tabular">{value}</dd>
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
    </div>
  );
}
