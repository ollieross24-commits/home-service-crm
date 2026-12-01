"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { createPayoutAction, payPayoutAction, previewPayoutAction, voidPayoutAction } from "../actions";

type Row = { id: string; site: string; hostName: string | null; period: string; salesCents: number; feesCents: number; productCostCents: number; amountCents: number; status: string; paidOn: string | null; method: string | null; commissionType: string; commissionBps: number };
type Preview = { grossCents: number; taxCents: number; feesCents: number; productCostCents: number; netCents: number; amountCents: number; machines: number; basis: string };

export function PayoutsView({ rows, sites, defaults, today }: { rows: Row[]; sites: { id: string; name: string }[]; defaults: { start: string; end: string; siteId: string }; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [siteId, setSiteId] = useState(defaults.siteId || sites[0]?.id || "");
  const [from, setFrom] = useState(defaults.start);
  const [to, setTo] = useState(defaults.end);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pay, setPay] = useState<Row | null>(null);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Calculate a payout" description="Only locations with a host split are listed." />
        <CardBody className="space-y-3">
          {sites.length === 0 ? (
            <p className="text-[13.5px] text-muted-foreground">Set a host split on a location first.</p>
          ) : (
            <ActionForm action={createPayoutAction} onSuccess={() => (setPreview(null), router.refresh())}>
              <FormError />
              <div className="grid gap-3 sm:grid-cols-4">
                <SelectField name="siteId" label="Location" value={siteId} onChange={(e) => (setSiteId(e.target.value), setPreview(null))} className="sm:col-span-2">
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SelectField>
                <TextField name="periodStart" label="From" type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPreview(null))} />
                <TextField name="periodEnd" label="To" type="date" value={to} onChange={(e) => (setTo(e.target.value), setPreview(null))} />
              </div>
              {preview && (
                <div className="mt-3 grid gap-1 rounded-lg bg-surface-2 p-3 text-[13.5px] sm:grid-cols-2">
                  <span>Sales recorded (incl. tax)</span>
                  <span className="tabular sm:text-right">{formatMoney(preview.grossCents)}</span>
                  <span>HST (not shared)</span>
                  <span className="tabular sm:text-right">−{formatMoney(preview.taxCents)}</span>
                  <span>Processing fees</span>
                  <span className="tabular sm:text-right">−{formatMoney(preview.feesCents)}</span>
                  <span>Product cost</span>
                  <span className="tabular sm:text-right">−{formatMoney(preview.productCostCents)}</span>
                  <span className="font-semibold">Host gets ({preview.basis})</span>
                  <span className="tabular font-semibold sm:text-right">{formatMoney(preview.amountCents)}</span>
                  {preview.grossCents === 0 && <span className="text-warning sm:col-span-2">No sales were recorded for this location in that period.</span>}
                </div>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await previewPayoutAction(siteId, from, to);
                      r.ok ? setPreview(r.data) : toast.error(r.message);
                    })
                  }
                >
                  Calculate
                </Button>
                {preview && <SubmitButton>Save payout</SubmitButton>}
              </div>
            </ActionForm>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Payouts" />
        {rows.length === 0 ? (
          <EmptyState title="No payouts yet" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Location</TH>
                <TH>Period</TH>
                <TH className="hidden text-right sm:table-cell">Sales</TH>
                <TH className="text-right">Amount</TH>
                <TH>Status</TH>
                <TH className="w-1" />
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <span className="font-medium">{r.site}</span>
                    {r.hostName && <span className="block text-[12px] text-muted-foreground">{r.hostName}</span>}
                  </TD>
                  <TD className="whitespace-nowrap tabular">{r.period}</TD>
                  <TD className="hidden text-right tabular sm:table-cell">{formatMoney(r.salesCents)}</TD>
                  <TD className="text-right tabular font-medium">{formatMoney(r.amountCents)}</TD>
                  <TD>
                    <Badge tone={r.status === "paid" ? "success" : r.status === "void" ? undefined : "warning"}>{r.status === "paid" ? `paid ${r.paidOn}` : r.status}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap">
                    {r.status === "draft" && (
                      <>
                        <Button size="sm" onClick={() => setPay(r)}>
                          Pay
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={pending}
                          onClick={() =>
                            confirm("Void this payout?") &&
                            start(async () => {
                              const x = await voidPayoutAction(r.id);
                              x.ok ? toast.success(x.message) : toast.error(x.message);
                              router.refresh();
                            })
                          }
                        >
                          Void
                        </Button>
                      </>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog open={!!pay} onOpenChange={(o) => !o && setPay(null)}>
        {pay && (
          <DialogContent title={`Pay ${pay.site} ${formatMoney(pay.amountCents)}`}>
            <ActionForm action={payPayoutAction} onSuccess={() => (setPay(null), router.refresh())}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="id" value={pay.id} />
                <SelectField name="method" label="Paid by" defaultValue="etransfer">
                  <option value="etransfer">Interac e-Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="direct_deposit">Direct deposit</option>
                  <option value="cash">Cash</option>
                  <option value="other">Other</option>
                </SelectField>
                <TextField name="paidOn" label="Paid on" type="date" defaultValue={today} required />
                <TextField name="reference" label="Reference" />
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Record payment</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
