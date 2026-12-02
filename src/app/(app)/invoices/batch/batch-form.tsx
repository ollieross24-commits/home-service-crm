"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { ReceiptText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { formatMoney } from "@/lib/money";
import { batchInvoiceAction } from "../actions";

type Row = {
  id: string;
  number: number;
  title: string | null;
  totalCents: number;
  customer: string;
  hasEmail: boolean;
  done: string;
};

export function BatchForm({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(rows.map((r) => r.id)),
  );
  const all = picked.size === rows.length;
  const total = rows
    .filter((r) => picked.has(r.id))
    .reduce((s, r) => s + r.totalCents, 0);
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // The form stays mounted when the list empties, so the "created" message still shows.
  return (
    <ActionForm
      action={batchInvoiceAction}
      onSuccess={() => router.refresh()}
      className="space-y-4"
    >
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ReceiptText />}
            title="Nothing to invoice"
            description="Every finished job already has an invoice."
          />
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <label className="flex items-center gap-3 border-b border-border bg-surface-2/60 px-4 py-2.5 text-[13px] font-medium">
              <Checkbox
                checked={all}
                onCheckedChange={() =>
                  setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))
                }
                aria-label="Select all jobs"
              />
              {picked.size} of {rows.length} selected
              <span className="ml-auto tabular">{formatMoney(total)}</span>
            </label>
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-surface-2/40">
                    <Checkbox
                      checked={picked.has(r.id)}
                      onCheckedChange={() => toggle(r.id)}
                      aria-label={`Job #${r.number} for ${r.customer}`}
                    />
                    {picked.has(r.id) && (
                      <input type="hidden" name="jobId" value={r.id} />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">
                        {r.customer}
                      </span>
                      <span className="block truncate text-[12.5px] text-muted-foreground">
                        Job #{r.number}
                        {r.title ? `, ${r.title}` : ""}
                        {r.done ? `, finished ${r.done}` : ""}
                        {!r.hasEmail && ", no email on file"}
                      </span>
                    </span>
                    <span className="shrink-0 text-[14px] font-medium tabular">
                      {formatMoney(r.totalCents)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-[13.5px]">
              <Checkbox name="email" defaultChecked /> Email each customer their
              invoice now
            </label>
            <SubmitButton
              disabled={picked.size === 0}
              className="w-full sm:w-auto"
            >
              Create {picked.size} {picked.size === 1 ? "invoice" : "invoices"}
            </SubmitButton>
          </div>
        </>
      )}
      <FormError />
    </ActionForm>
  );
}
