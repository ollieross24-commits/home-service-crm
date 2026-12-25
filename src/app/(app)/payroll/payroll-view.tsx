"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, FileCheck2, Plus, ShieldCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Checkbox, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { TeamPay, type TeamPayRow } from "./team-pay";
import { createRunAction, remittanceAction, saveRuleSetAction, verifyRuleSetAction } from "./actions";
import { formatDayRange, formatDay } from "@/lib/dates";
import { codeWords } from "@/lib/code-words";

type Run = { id: string; periodStart: string; periodEnd: string; payDate: string; frequency: string; status: string; people: number; grossCents: number; netCents: number; unpaidCents: number };
type Rule = { id: string; jurisdiction: string; effectiveFrom: string; edition: string; parameters: string; sourceUrl: string | null; verifiedAt: string | null; verifiedByName: string | null };
type Remit = { period: string; owedCents: number; employeeCents: number; employerCents: number; dueDate: string; remittedOn: string | null; reference: string | null };
type T4 = { userId: string; name: string; province: string; sinLast3: string | null; box14: number; box16: number; box16A: number; box18: number; box22: number };
export type Stub = { id: string; periodStart: string; periodEnd: string; payDate: string; grossCents: number; netCents: number; cppCents: number; eiCents: number; taxCents: number; hours: number; paidAt: string | null; lines: { description: string; quantity: number | null; amountCents: number }[] };

const STATUS_TONE: Record<string, "warning" | "primary" | "success" | undefined> = { draft: "warning", approved: "primary", paid: "success" };
const m = (c: number) => formatMoney(c);

/** Amounts in cents, rates as decimals (0.0595 = 5.95%). Every zero must be replaced with the figure from the CRA guide. */
const TEMPLATES: Record<string, object> = {
  CA: {
    federal: { brackets: [{ threshold: 0, rate: 0, constant: 0 }], bpa: { max: 0, min: 0, reduceFrom: 0, reduceTo: 0 }, canadaEmploymentAmount: 0, lowestRate: 0 },
    cpp: { ympe: 0, yampe: 0, basicExemption: 0, rate: 0, baseRate: 0, firstAdditionalRate: 0, cpp2Rate: 0, maxContribution: 0, maxCpp2: 0 },
    ei: { maxInsurable: 0, rate: 0, maxPremium: 0, employerMultiplier: 1.4 },
  },
  PE: {
    provincial: { brackets: [{ threshold: 0, rate: 0, constant: 0 }], bpa: 0, lowestRate: 0, reduction: { amount: 0, threshold: 0, rate: 0 }, vacation: [{ afterYears: 0, bps: 400 }, { afterYears: 8, bps: 600 }] },
  },
};

export function PayrollView(
  props:
    | { mode: "employee"; today: string; year: number; stubs: Stub[] }
    | { mode: "manager"; today: string; year: number; tab: string; perms: { run: boolean; approve: boolean; pay: boolean }; suggestion: { periodStart: string; periodEnd: string; payDate: string; frequency: string }; runs: Run[]; rules: Rule[]; remittances: Remit[]; t4: T4[]; stubs: Stub[]; team: TeamPayRow[] },
) {
  const router = useRouter();
  if (props.mode === "employee") return <MyStubs stubs={props.stubs} />;
  return (
    <Tabs value={props.tab} onValueChange={(t) => router.replace(`/payroll?tab=${t}${props.year ? `&year=${props.year}` : ""}`, { scroll: false })}>
      <TabsList className="mb-4">
        <TabsTrigger value="runs">Pay runs</TabsTrigger>
        <TabsTrigger value="team">Team pay</TabsTrigger>
        <TabsTrigger value="remittances">CRA remittances</TabsTrigger>
        <TabsTrigger value="t4">Year end (T4)</TabsTrigger>
        <TabsTrigger value="rates">Tax rates</TabsTrigger>
        <TabsTrigger value="mine">My pay</TabsTrigger>
      </TabsList>
      <TabsContent value="runs">
        <Runs runs={props.runs} canRun={props.perms.run} suggestion={props.suggestion} />
      </TabsContent>
      <TabsContent value="team">
        <TeamPay rows={props.team} canEdit={props.perms.run} today={props.today} />
      </TabsContent>
      <TabsContent value="remittances">
        <Remittances rows={props.remittances} canPay={props.perms.pay} today={props.today} year={props.year} />
      </TabsContent>
      <TabsContent value="t4">
        <T4Table rows={props.t4} year={props.year} />
      </TabsContent>
      <TabsContent value="rates">
        <RuleSets rules={props.rules} canEdit={props.perms.run} canVerify={props.perms.approve} />
      </TabsContent>
      <TabsContent value="mine">
        <MyStubs stubs={props.stubs} />
      </TabsContent>
    </Tabs>
  );
}

function YearNav({ year, tab }: { year: number; tab: string }) {
  return (
    <div className="flex gap-1">
      <Link className={buttonVariants({ variant: "ghost", size: "sm" })} href={`/payroll?tab=${tab}&year=${year - 1}`}>
        <ChevronLeft aria-hidden /> {year - 1}
      </Link>
      <Link className={buttonVariants({ variant: "ghost", size: "sm" })} href={`/payroll?tab=${tab}&year=${year + 1}`}>
        {year + 1} <ChevronRight aria-hidden />
      </Link>
    </div>
  );
}

function Runs({ runs, canRun, suggestion }: { runs: Run[]; canRun: boolean; suggestion: { periodStart: string; periodEnd: string; payDate: string; frequency: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader
        title="Pay runs"
        description="Each run gathers approved hours, completed jobs and commissions for the period."
        actions={
          canRun && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus /> New pay run
            </Button>
          )
        }
      />
      {runs.length === 0 ? (
        <EmptyState title="No pay runs yet" description="Set each person's pay under Team pay, then start a pay run for the period." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Period</TH>
              <TH>Pay date</TH>
              <TH className="hidden sm:table-cell">People</TH>
              <TH className="text-right">Gross</TH>
              <TH className="text-right">Net</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {runs.map((r) => (
              <TR key={r.id}>
                <TD>
                  <Link href={`/payroll/${r.id}`} className="font-medium hover:underline">
                    {formatDayRange(r.periodStart, r.periodEnd)}
                  </Link>
                  <span className="ml-2 text-caption text-muted-foreground">{codeWords(r.frequency)}</span>
                </TD>
                <TD className="tabular">{formatDay(r.payDate)}</TD>
                <TD className="hidden sm:table-cell">{r.people}</TD>
                <TD className="text-right tabular">{m(r.grossCents)}</TD>
                <TD className="text-right tabular">{m(r.netCents)}</TD>
                <TD>
                  <Badge tone={STATUS_TONE[r.status]}>{codeWords(r.status)}</Badge>
                  {r.status === "approved" && r.unpaidCents > 0 && <span className="ml-1 text-caption text-muted-foreground">{m(r.unpaidCents)} to pay</span>}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="New pay run">
          <ActionForm action={createRunAction} successToast={false}>
            <DialogBody>
              <FormError />
              <SelectField name="frequency" label="Pay frequency" defaultValue={suggestion.frequency}>
                <option value="weekly">Weekly</option>
                <option value="biweekly">Every two weeks</option>
                <option value="semimonthly">Twice a month</option>
                <option value="monthly">Monthly</option>
              </SelectField>
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField name="periodStart" label="Period start" type="date" defaultValue={suggestion.periodStart} required />
                <TextField name="periodEnd" label="Period end" type="date" defaultValue={suggestion.periodEnd} required />
                <TextField name="payDate" label="Pay date" type="date" defaultValue={suggestion.payDate} required />
              </div>
              <p className="text-small text-muted-foreground">Only approved time is paid. Approve the period&apos;s hours on the Time clock page first.</p>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <SubmitButton>Calculate</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Remittances({ rows, canPay, today, year }: { rows: Remit[]; canPay: boolean; today: string; year: number }) {
  const [rec, setRec] = useState<Remit | null>(null);
  return (
    <Card>
      <CardHeader title={`Source deductions owed to the CRA · ${year}`} description="Employee CPP, EI and income tax withheld plus the employer's CPP and EI. Regular remitters pay by the 15th of the next month." actions={<YearNav year={year} tab="remittances" />} />
      {rows.length === 0 ? (
        <EmptyState title="Nothing owed" description="Amounts appear once a pay run is approved." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Month</TH>
              <TH className="hidden text-right sm:table-cell">Employee</TH>
              <TH className="hidden text-right sm:table-cell">Employer</TH>
              <TH className="text-right">Total</TH>
              <TH>Due</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.period}>
                <TD className="font-medium">{r.period}</TD>
                <TD className="hidden text-right tabular sm:table-cell">{m(r.employeeCents)}</TD>
                <TD className="hidden text-right tabular sm:table-cell">{m(r.employerCents)}</TD>
                <TD className="text-right tabular font-medium">{m(r.owedCents)}</TD>
                <TD className="tabular">{formatDay(r.dueDate)}</TD>
                <TD>
                  {r.remittedOn ? (
                    <Badge tone="success">Remitted {formatDay(r.remittedOn)}</Badge>
                  ) : canPay ? (
                    <Button size="sm" variant={r.dueDate < today ? "danger" : "secondary"} onClick={() => setRec(r)}>
                      {r.dueDate < today ? "Overdue, record payment" : "Record payment"}
                    </Button>
                  ) : (
                    <Badge tone={r.dueDate < today ? "danger" : "warning"}>{r.dueDate < today ? "Overdue" : "Due"}</Badge>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog open={!!rec} onOpenChange={(o) => !o && setRec(null)}>
        {rec && (
          <DialogContent title={`Record remittance · ${rec.period}`}>
            <ActionForm action={remittanceAction} onSuccess={() => setRec(null)}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="period" value={rec.period} />
                <TextField name="amount" label="Amount paid to the CRA" defaultValue={(rec.owedCents / 100).toFixed(2)} inputMode="decimal" required />
                <TextField name="remittedOn" label="Paid on" type="date" defaultValue={today} required />
                <TextField name="reference" label="Confirmation number" />
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Record</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}

function T4Table({ rows, year }: { rows: T4[]; year: number }) {
  return (
    <Card>
      <CardHeader
        title={`T4 totals · ${year}`}
        description="Box totals from approved pay runs, for filling in T4 slips and the T4 Summary. File them with the CRA by the end of February."
        actions={
          <div className="flex gap-2">
            <YearNav year={year} tab="t4" />
            <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={`/api/export/t4?year=${year}`}>
              <Download /> CSV
            </a>
          </div>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title={`No approved pay in ${year}`} />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Employee</TH>
              <TH className="hidden sm:table-cell">Prov.</TH>
              <TH className="text-right">14 Income</TH>
              <TH className="text-right">16 CPP</TH>
              <TH className="hidden text-right md:table-cell">16A CPP2</TH>
              <TH className="text-right">18 EI</TH>
              <TH className="text-right">22 Tax</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.userId}>
                <TD className="font-medium">
                  {r.name}
                  {!r.sinLast3 && <span className="ml-2 text-caption text-danger">no SIN on file</span>}
                </TD>
                <TD className="hidden sm:table-cell">{r.province}</TD>
                <TD className="text-right tabular">{m(r.box14)}</TD>
                <TD className="text-right tabular">{m(r.box16)}</TD>
                <TD className="hidden text-right tabular md:table-cell">{m(r.box16A)}</TD>
                <TD className="text-right tabular">{m(r.box18)}</TD>
                <TD className="text-right tabular">{m(r.box22)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function RuleSets({ rules, canEdit, canVerify }: { rules: Rule[]; canEdit: boolean; canVerify: boolean }) {
  const [editing, setEditing] = useState<Rule | "CA" | "PE" | null>(null);
  const [verifying, setVerifying] = useState<Rule | null>(null);
  const e = editing && typeof editing === "object" ? editing : null;
  const j: string = e ? e.jurisdiction : typeof editing === "string" ? editing : "CA";
  return (
    <div className="space-y-4">
      <Alert tone="info" title="Where these numbers come from">
        Each January (and sometimes July) the CRA publishes guide T4127, <em>Payroll Deductions Formulas</em>, on canada.ca. Copy the federal brackets, constants, basic personal amount, CPP and EI figures into a <strong>CA</strong> rate set, and the Prince Edward Island table into a <strong>PE</strong> set. Amounts are in cents; rates are decimals (5.95% = 0.0595). After checking the numbers against the guide, mark the set verified. You can check results against the CRA&apos;s online calculator (PDOC).
      </Alert>
      <Card>
        <CardHeader
          title="Payroll tax rates"
          actions={
            canEdit && (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing("CA")}>
                  <Plus /> Federal / CPP / EI
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing("PE")}>
                  <Plus /> Provincial
                </Button>
              </div>
            )
          }
        />
        {rules.length === 0 ? (
          <EmptyState title="No rates entered" description="Payroll can be calculated without them, but no pay run can be approved until both a CA and a provincial set are verified." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Jurisdiction</TH>
                <TH>Effective</TH>
                <TH>Edition</TH>
                <TH>Status</TH>
                <TH className="w-1" />
              </TR>
            </THead>
            <TBody>
              {rules.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">{r.jurisdiction === "CA" ? "Federal, CPP, EI" : r.jurisdiction}</TD>
                  <TD className="tabular">{r.effectiveFrom}</TD>
                  <TD>{r.edition}</TD>
                  <TD>
                    {r.verifiedAt ? (
                      <Badge tone="success">
                        <ShieldCheck className="size-3" /> Verified{r.verifiedByName ? ` by ${r.verifiedByName}` : ""}
                      </Badge>
                    ) : (
                      <Badge tone="warning">Not verified</Badge>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap">
                    {canEdit && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                        Edit
                      </Button>
                    )}
                    {canVerify && !r.verifiedAt && (
                      <Button size="sm" variant="secondary" onClick={() => setVerifying(r)}>
                        <FileCheck2 /> Verify
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={j === "CA" ? "Federal, CPP and EI rates" : "Provincial rates"} className="max-w-2xl">
            <ActionForm action={saveRuleSetAction} onSuccess={() => setEditing(null)}>
              <DialogBody>
                <FormError />
                {e && <input type="hidden" name="id" value={e.id} />}
                <div className="grid gap-3 sm:grid-cols-3">
                  {j === "CA" ? <input type="hidden" name="jurisdiction" value="CA" /> : (
                    <SelectField name="jurisdiction" label="Province" defaultValue={j}>
                      {["PE", "NS", "NB", "NL", "ON", "MB", "SK", "AB", "BC", "YT", "NT", "NU"].map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </SelectField>
                  )}
                  <TextField name="effectiveFrom" label="Effective from" type="date" defaultValue={e?.effectiveFrom ?? ""} required />
                  <TextField name="edition" label="Guide edition" placeholder="T4127 January 2027" defaultValue={e?.edition ?? ""} required className={j === "CA" ? "sm:col-span-2" : ""} />
                </div>
                <TextField name="sourceUrl" label="Source link" type="url" placeholder="https://www.canada.ca/…" defaultValue={e?.sourceUrl ?? ""} />
                <TextAreaField name="parameters" label="Parameters (JSON)" rows={16} className="font-mono text-caption" defaultValue={e?.parameters ?? JSON.stringify(TEMPLATES[j === "CA" ? "CA" : "PE"], null, 2)} hint="Replace every 0 with the figure from the guide. Saving clears verification." />
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton>Save</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!verifying} onOpenChange={(o) => !o && setVerifying(null)}>
        {verifying && (
          <DialogContent title={`Verify ${verifying.jurisdiction} · ${verifying.edition}`}>
            <ActionForm action={verifyRuleSetAction} onSuccess={() => setVerifying(null)}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="id" value={verifying.id} />
                <pre className="max-h-72 overflow-auto rounded-md bg-surface-2 p-3 text-caption">{verifying.parameters}</pre>
                <label className="flex items-start gap-2 text-body">
                  <Checkbox name="confirm" className="mt-0.5" />I checked every number above against the CRA guide for this period.
                </label>
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Mark verified</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

export function MyStubs({ stubs }: { stubs: Stub[] }) {
  if (!stubs.length)
    return (
      <Card>
        <EmptyState title="No pay stubs yet" description="Stubs appear here once a pay run is approved." />
      </Card>
    );
  return (
    <div className="space-y-3">
      {stubs.map((s) => (
        <Card key={s.id}>
          <CardHeader title={`Paid for ${formatDayRange(s.periodStart, s.periodEnd)}`} description={`Pay date ${formatDay(s.payDate)}${s.hours ? ` · ${s.hours} h` : ""}`} actions={s.paidAt ? <Badge tone="success">Paid</Badge> : <Badge tone="primary">Approved</Badge>} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 text-body">
              {s.lines.map((l, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">{l.description}</span>
                  <span className="tabular">{m(l.amountCents)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-body">
              <Row label="Gross" v={s.grossCents} />
              <Row label="CPP" v={-s.cppCents} />
              <Row label="EI" v={-s.eiCents} />
              <Row label="Income tax" v={-s.taxCents} />
              <div className="flex justify-between border-t border-border pt-1 font-semibold">
                <span>Net pay</span>
                <span className="tabular">{m(s.netCents)}</span>
              </div>
            </div>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

function Row({ label, v }: { label: string; v: number }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular">{m(v || 0)}</span>
    </div>
  );
}
