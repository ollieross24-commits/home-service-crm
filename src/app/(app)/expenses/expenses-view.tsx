"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Pencil, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { UploadButton } from "@/components/crm/file-upload";
import { centsToInput, formatMoney } from "@/lib/money";
import { addCategoryAction, deleteExpenseAction, saveExpenseAction } from "./actions";

type Row = { id: string; vendor: string; description: string | null; categoryId: string; categoryName: string; amountCents: number; taxCents: number; totalCents: number; incurredOn: string; paymentMethod: string; paidFrom: string; receiptFileId: string | null };

export function ExpensesView(p: {
  rows: Row[];
  categories: { id: string; name: string }[];
  totals: { amountCents: number; taxCents: number; count: number };
  byCategory: { name: string; amountCents: number }[];
  perms: { create: boolean; edit: boolean; del: boolean; manage: boolean };
  openNew: boolean;
  today: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Row | "new" | null>(p.openNew && p.perms.create ? "new" : null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [, start] = useTransition();
  const e = editing === "new" ? null : editing;
  const max = Math.max(1, ...p.byCategory.map((b) => b.amountCents));
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
      <Card>
        <CardHeader
          title={`${p.totals.count} expenses`}
          description={`${formatMoney(p.totals.amountCents)} before tax · ${formatMoney(p.totals.taxCents)} HST to claim back`}
          actions={
            p.perms.create && (
              <Button
                onClick={() => {
                  setReceipt(null);
                  setEditing("new");
                }}
              >
                <Plus /> Add expense
              </Button>
            )
          }
        />
        {p.rows.length === 0 ? (
          <EmptyState icon={<ShoppingBag />} title="No expenses in this period" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Date</TH>
                <TH>Vendor</TH>
                <TH className="hidden md:table-cell">Category</TH>
                <TH className="text-right">Amount</TH>
                <TH className="hidden sm:table-cell text-right">HST</TH>
                <TH className="w-20" />
              </TR>
            </THead>
            <TBody>
              {p.rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap text-muted-foreground">{r.incurredOn}</TD>
                  <TD>
                    <p className="font-medium">{r.vendor}</p>
                    {r.description && <p className="max-w-60 truncate text-[12.5px] text-muted-foreground">{r.description}</p>}
                  </TD>
                  <TD className="hidden text-muted-foreground md:table-cell">{r.categoryName}</TD>
                  <TD className="text-right tabular">{formatMoney(r.amountCents)}</TD>
                  <TD className="hidden text-right tabular text-muted-foreground sm:table-cell">{formatMoney(r.taxCents)}</TD>
                  <TD>
                    <div className="flex justify-end">
                      {r.receiptFileId && (
                        <a href={`/api/files/${r.receiptFileId}`} target="_blank" rel="noreferrer" aria-label="Open receipt" className="rounded p-1.5 text-muted-foreground hover:bg-surface-2">
                          <Paperclip className="size-4" />
                        </a>
                      )}
                      {p.perms.edit && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${r.vendor}`}
                          onClick={() => {
                            setReceipt(r.receiptFileId);
                            setEditing(r);
                          }}
                        >
                          <Pencil />
                        </Button>
                      )}
                      {p.perms.del && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${r.vendor}`}
                          onClick={() =>
                            confirm("Delete this expense? It's reversed in your books.") &&
                            start(async () => {
                              const res = await deleteExpenseAction(r.id);
                              res.ok ? toast.success(res.message) : toast.error(res.message);
                              router.refresh();
                            })
                          }
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Card className="h-fit">
        <CardHeader
          title="By category"
          actions={
            p.perms.manage && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const name = prompt("New category name");
                  if (name)
                    start(async () => {
                      const r = await addCategoryAction(name);
                      r.ok ? toast.success(r.message) : toast.error(r.message);
                      router.refresh();
                    });
                }}
              >
                <Plus /> Category
              </Button>
            )
          }
        />
        <CardBody className="space-y-2.5">
          {p.byCategory.length === 0 && <p className="text-[13px] text-muted-foreground">Nothing yet.</p>}
          {p.byCategory.map((b) => (
            <div key={b.name} className="text-[13px]">
              <div className="mb-1 flex justify-between">
                <span>{b.name}</span>
                <span className="tabular text-muted-foreground">{formatMoney(b.amountCents)}</span>
              </div>
              <div className="h-1.5 rounded bg-surface-2">
                <div className="h-1.5 rounded bg-primary" style={{ width: `${(b.amountCents / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </CardBody>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={e ? "Edit expense" : "Add expense"} size="lg">
            <ActionForm action={saveExpenseAction} onSuccess={() => setEditing(null)}>
              <DialogBody>
                <FormError />
                {e && <input type="hidden" name="id" value={e.id} />}
                <input type="hidden" name="receiptFileId" value={receipt ?? ""} />
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border-strong p-3 text-[13px]">
                  <UploadButton kind="receipt" label={receipt ? "Replace receipt" : "Attach receipt"} camera accept="image/*,application/pdf" multiple={false} onUploaded={(f) => setReceipt(f[0].id)} />
                  {receipt ? (
                    <a href={`/api/files/${receipt}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                      Receipt attached
                    </a>
                  ) : (
                    <span className="text-muted-foreground">Photo or PDF. Reading amounts from receipts automatically arrives with the AI phase.</span>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="vendor" label="Paid to" defaultValue={e?.vendor ?? ""} required />
                  <TextField name="incurredOn" label="Date" type="date" defaultValue={e?.incurredOn ?? p.today} required />
                  <SelectField name="categoryId" label="Category" defaultValue={e?.categoryId ?? p.categories[0]?.id} required>
                    {p.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectField>
                  <TextField name="description" label="Note" defaultValue={e?.description ?? ""} />
                  <TextField name="amount" label="Amount before tax ($)" inputMode="decimal" defaultValue={e ? centsToInput(e.amountCents) : ""} required />
                  <TextField name="tax" label="GST/HST paid ($)" inputMode="decimal" defaultValue={e ? centsToInput(e.taxCents) : ""} hint="Claimable as an input tax credit." />
                  <SelectField name="paymentMethod" label="Paid by" defaultValue={e?.paymentMethod ?? "card"}>
                    <option value="card">Credit card</option>
                    <option value="debit">Debit</option>
                    <option value="etransfer">e-Transfer</option>
                    <option value="cash">Cash</option>
                    <option value="cheque">Cheque</option>
                    <option value="other">Other</option>
                  </SelectField>
                  <SelectField name="paidFrom" label="Money came from" defaultValue={e?.paidFrom ?? "bank"}>
                    <option value="bank">Business bank account</option>
                    <option value="cash">Business cash</option>
                    <option value="owner">Owner paid personally</option>
                  </SelectField>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton>Save expense</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
