"use client";
import { useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { setPayAction } from "./actions";

type Rates = {
  hourly: number | null;
  minimum_hourly: number | null;
  job_percent: number | null;
  commission_percent: number | null;
  per_job: number | null;
};
export type TeamPayRow = {
  userId: string;
  name: string;
  role: string | null;
  rates: Rates;
};

const money = (c: number | null) => (c === null ? "—" : formatMoney(c));
const pct = (b: number | null) =>
  b === null ? "—" : `${(b / 100).toFixed(b % 100 ? 2 : 0)}%`;
const field = (v: number | null) =>
  v === null ? "" : (v / 100).toFixed(v % 100 ? 2 : 0);

/** Everyone's current pay in one table, each row editable in one go. */
export function TeamPay({
  rows,
  canEdit,
  today,
}: {
  rows: TeamPayRow[];
  canEdit: boolean;
  today: string;
}) {
  const [editing, setEditing] = useState<TeamPayRow | null>(null);
  return (
    <Card>
      <CardHeader
        title="Team pay"
        description="Commission, job percent and hourly pay for each person. A guaranteed wage pays whichever is more each pay period: what their jobs earned, or their hours × the guaranteed wage."
      />
      {rows.length === 0 ? (
        <EmptyState title="No one on the team yet" />
      ) : (
        <>
          <ul className="divide-y divide-border sm:hidden">
            {rows.map((r) => (
              <li key={r.userId} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/team/${r.userId}`}
                    className="font-medium hover:underline"
                  >
                    {r.name}
                  </Link>
                  {r.role && (
                    <span className="ml-1.5 text-[12px] text-muted-foreground">
                      {r.role}
                    </span>
                  )}
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12.5px]">
                    <dt className="text-muted-foreground">% of job</dt>
                    <dd className="tabular">{pct(r.rates.job_percent)}</dd>
                    <dt className="text-muted-foreground">Sales commission</dt>
                    <dd className="tabular">
                      {pct(r.rates.commission_percent)}
                    </dd>
                    <dt className="text-muted-foreground">Guaranteed wage</dt>
                    <dd className="tabular">
                      {r.rates.minimum_hourly === null
                        ? "—"
                        : `${money(r.rates.minimum_hourly)}/h`}
                    </dd>
                    {r.rates.hourly !== null && (
                      <>
                        <dt className="text-muted-foreground">Hourly</dt>
                        <dd className="tabular">{money(r.rates.hourly)}/h</dd>
                      </>
                    )}
                    {r.rates.per_job !== null && (
                      <>
                        <dt className="text-muted-foreground">Per job</dt>
                        <dd className="tabular">{money(r.rates.per_job)}</dd>
                      </>
                    )}
                  </dl>
                </div>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing(r)}
                    aria-label={`Edit pay for ${r.name}`}
                  >
                    <Pencil /> Edit
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="hidden sm:block">
            <Table>
              <THead>
                <TR>
                  <TH>Person</TH>
                  <TH className="text-right">% of job</TH>
                  <TH className="text-right">Sales commission</TH>
                  <TH className="text-right">Guaranteed wage</TH>
                  <TH className="hidden text-right sm:table-cell">Hourly</TH>
                  <TH className="hidden text-right sm:table-cell">Per job</TH>
                  {canEdit && <TH className="w-1" />}
                </TR>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.userId}>
                    <TD>
                      <Link
                        href={`/team/${r.userId}`}
                        className="font-medium hover:underline"
                      >
                        {r.name}
                      </Link>
                      {r.role && (
                        <div className="text-[12px] text-muted-foreground">
                          {r.role}
                        </div>
                      )}
                    </TD>
                    <TD className="text-right tabular">
                      {pct(r.rates.job_percent)}
                    </TD>
                    <TD className="text-right tabular">
                      {pct(r.rates.commission_percent)}
                    </TD>
                    <TD className="text-right tabular">
                      {r.rates.minimum_hourly === null
                        ? "—"
                        : `${money(r.rates.minimum_hourly)}/h`}
                    </TD>
                    <TD className="hidden text-right tabular sm:table-cell">
                      {r.rates.hourly === null
                        ? "—"
                        : `${money(r.rates.hourly)}/h`}
                    </TD>
                    <TD className="hidden text-right tabular sm:table-cell">
                      {money(r.rates.per_job)}
                    </TD>
                    {canEdit && (
                      <TD>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditing(r)}
                          aria-label={`Edit pay for ${r.name}`}
                        >
                          <Pencil /> Edit
                        </Button>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={`Pay for ${editing.name}`}>
            <ActionForm
              action={setPayAction}
              onSuccess={() => setEditing(null)}
            >
              <DialogBody>
                <FormError />
                <input type="hidden" name="userId" value={editing.userId} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    name="job_percent"
                    label="% of each job they work"
                    hint="Split evenly when a crew shares a job"
                    inputMode="decimal"
                    defaultValue={field(editing.rates.job_percent)}
                    placeholder="e.g. 30"
                  />
                  <TextField
                    name="commission_percent"
                    label="Sales commission %"
                    hint="On jobs they sold"
                    inputMode="decimal"
                    defaultValue={field(editing.rates.commission_percent)}
                    placeholder="e.g. 10"
                  />
                  <TextField
                    name="minimum_hourly"
                    label="Guaranteed wage ($/h)"
                    hint="Set to minimum wage so a slow week still pays at least this"
                    inputMode="decimal"
                    defaultValue={field(editing.rates.minimum_hourly)}
                  />
                  <TextField
                    name="hourly"
                    label="Hourly ($/h)"
                    hint="Paid on top of anything else"
                    inputMode="decimal"
                    defaultValue={field(editing.rates.hourly)}
                  />
                  <TextField
                    name="per_job"
                    label="Flat $ per job"
                    inputMode="decimal"
                    defaultValue={field(editing.rates.per_job)}
                  />
                  <TextField
                    name="effectiveFrom"
                    label="Starts"
                    type="date"
                    defaultValue={today}
                    required
                  />
                </div>
                <p className="text-[12.5px] text-muted-foreground">
                  Leave a box blank for none. Pay that&apos;s already been run
                  keeps the old rates.
                </p>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </Button>
                <SubmitButton>Save pay</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}
