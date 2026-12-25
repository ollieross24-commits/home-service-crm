"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, Plus, RefreshCw, Wallet } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { formatMoney } from "@/lib/money";
import { adjustmentAction, approveRunAction, markPaidAction, recalcAction } from "../actions";
import { formatDay } from "@/lib/dates";
import { codeWords } from "@/lib/code-words";

type Stub = {
  id: string; userId: string; name: string; province: string; hours: number; jobs: number;
  grossCents: number; vacationCents: number; cppCents: number; eiCents: number; fedCents: number; provCents: number; netCents: number; employerCents: number;
  missing: string[]; problems: string[]; paidAt: string | null; paymentMethod: string | null;
  lines: { id: string; kind: string; description: string; quantity: number | null; amountCents: number }[];
};
const m = (c: number) => formatMoney(c);

export function RunView({ run, stubs, perms, today }: { run: { id: string; status: string }; stubs: Stub[]; perms: { run: boolean; approve: boolean; pay: boolean }; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [adjFor, setAdjFor] = useState<Stub | null>(null);
  const [payFor, setPayFor] = useState<Stub | null>(null);
  const draft = run.status === "draft";
  const blocked = stubs.some((s) => s.missing.length || s.problems.length);
  const sum = (k: keyof Stub) => stubs.reduce((a, s) => a + (s[k] as number), 0);
  const act = (fn: () => Promise<{ ok: boolean | null; message?: string }>) =>
    start(async () => {
      const r = await fn();
      r.ok ? toast.success(r.message) : toast.error(r.message ?? "Failed");
      router.refresh();
    });
  const missing = [...new Set(stubs.flatMap((s) => s.missing))];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Gross pay", sum("grossCents")],
          ["Deductions", sum("cppCents") + sum("eiCents") + sum("fedCents") + sum("provCents")],
          ["Net pay", sum("netCents")],
          ["Employer CPP + EI", sum("employerCents")],
        ].map(([l, v]) => (
          <Card key={l as string} className="p-4">
            <p className="text-small text-muted-foreground">{l}</p>
            <p className="mt-1 text-xl font-semibold tabular">{m(v as number)}</p>
          </Card>
        ))}
      </div>
      {draft && missing.length > 0 && (
        <Alert tone="warning" title="Deductions not calculated">
          No verified CRA rates for: {missing.join("; ")}. Enter and verify them under Payroll → Tax rates, then recalculate.
        </Alert>
      )}
      {draft && (
        <div className="flex flex-wrap gap-2">
          {perms.run && (
            <Button variant="secondary" loading={pending} onClick={() => act(() => recalcAction(run.id))}>
              <RefreshCw /> Recalculate
            </Button>
          )}
          {perms.approve && (
            <Button
              loading={pending}
              disabled={blocked || !stubs.length}
              onClick={() => {
                if (confirm("Approve this pay run? Stubs are frozen, the hours used are locked, and wages are posted to the books.")) act(() => approveRunAction(run.id));
              }}
            >
              <CheckCircle2 /> Approve pay run
            </Button>
          )}
        </div>
      )}
      {stubs.length === 0 ? (
        <Card>
          <EmptyState title="Nobody to pay in this period" description="Pay comes from approved time entries, completed jobs and commissions. Check pay rates on the Team page and approved hours on the Time clock page, then recalculate." />
        </Card>
      ) : (
        stubs.map((s) => (
          <Card key={s.id}>
            <CardHeader
              title={s.name}
              description={`${s.province} · ${s.hours} h · ${s.jobs} jobs`}
              actions={
                <div className="flex items-center gap-2">
                  {s.paidAt ? (
                    <Badge tone="success">Paid {formatDay(s.paidAt)}{s.paymentMethod ? ` · ${codeWords(s.paymentMethod)}` : ""}</Badge>
                  ) : !draft && perms.pay ? (
                    <Button size="sm" onClick={() => setPayFor(s)}>
                      <Wallet /> Record payment
                    </Button>
                  ) : null}
                  {draft && perms.run && (
                    <Button size="sm" variant="ghost" onClick={() => setAdjFor(s)}>
                      <Plus /> Adjustment
                    </Button>
                  )}
                </div>
              }
            />
            <CardBody className="space-y-3">
              {s.problems.map((p) => (
                <Alert key={p} tone="danger">
                  {p}
                </Alert>
              ))}
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-1 text-small text-muted-foreground">
                  <ChevronDown className="size-4 transition group-open:rotate-180" /> {s.lines.length} earnings lines
                </summary>
                <div className="mt-2 space-y-1 text-small">
                  {s.lines.map((l) => (
                    <div key={l.id} className="flex justify-between gap-3">
                      <span className="text-muted-foreground">{l.description}{l.quantity && l.kind === "hourly" ? ` · ${l.quantity} h` : ""}</span>
                      <span className="tabular">{m(l.amountCents)}</span>
                    </div>
                  ))}
                </div>
              </details>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-body sm:grid-cols-4">
                <Kv k="Gross" v={s.grossCents} />
                <Kv k="Vacation pay" v={s.vacationCents} />
                <Kv k="CPP" v={-s.cppCents} />
                <Kv k="EI" v={-s.eiCents} />
                <Kv k="Federal tax" v={-s.fedCents} />
                <Kv k="Provincial tax" v={-s.provCents} />
                <Kv k="Employer CPP + EI" v={s.employerCents} />
                <div className="flex justify-between font-semibold">
                  <span>Net</span>
                  <span className="tabular">{m(s.netCents)}</span>
                </div>
              </div>
            </CardBody>
          </Card>
        ))
      )}
      <Dialog open={!!adjFor} onOpenChange={(o) => !o && setAdjFor(null)}>
        {adjFor && (
          <DialogContent title={`Adjustment · ${adjFor.name}`}>
            <ActionForm action={adjustmentAction} onSuccess={() => setAdjFor(null)}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="payRunId" value={run.id} />
                <input type="hidden" name="userId" value={adjFor.userId} />
                <TextField name="description" label="Description" placeholder="Stat holiday pay, bonus, tool reimbursement…" required />
                <TextField name="amount" label="Amount (negative to deduct)" inputMode="decimal" required />
                <label className="flex items-center gap-2 text-body">
                  <Checkbox name="taxable" defaultChecked /> Taxable (uncheck for expense reimbursements)
                </label>
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Add and recalculate</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!payFor} onOpenChange={(o) => !o && setPayFor(null)}>
        {payFor && (
          <DialogContent title={`Pay ${payFor.name} ${m(payFor.netCents)}`}>
            <ActionForm action={markPaidAction} onSuccess={() => setPayFor(null)}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="stubId" value={payFor.id} />
                <input type="hidden" name="runId" value={run.id} />
                <SelectField name="method" label="Paid by" defaultValue="etransfer">
                  <option value="etransfer">Interac e-Transfer</option>
                  <option value="direct_deposit">Direct deposit</option>
                  <option value="cheque">Cheque</option>
                  <option value="cash">Cash</option>
                  <option value="other">Other</option>
                </SelectField>
                <TextField name="paidOn" label="Paid on" type="date" defaultValue={today} required />
                <TextField name="reference" label="Reference" placeholder="e-Transfer or cheque number" />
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

function Kv({ k, v }: { k: string; v: number }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{k}</span>
      <span className="tabular">{m(v || 0)}</span>
    </div>
  );
}
