"use client";
import { useState } from "react";
import { MapPinCheck, Plus } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { saveExpenseAction } from "../../expenses/actions";

export type JobProfitData = {
  revenueCents: number;
  labour: {
    userId: string;
    name: string;
    lines: { label: string; cents: number }[];
    cents: number;
  }[];
  labourCents: number;
  expenses: {
    id: string;
    vendor: string;
    description: string | null;
    amountCents: number;
    incurredOn: string;
  }[];
  expenseCents: number;
  profitCents: number;
  marginPct: number | null;
  onSite: { minutes: number; gps: "verified" | "away" | "none" } | null;
  estimated: boolean;
  missingRates: string[];
};

/** Revenue, minus crew pay and commission, minus costs logged against the job. */
export function JobProfitCard({
  jobId,
  data,
  categories,
  today,
}: {
  jobId: string;
  data: JobProfitData;
  categories: { id: string; name: string }[] | null;
  today: string;
}) {
  const [adding, setAdding] = useState(false);
  const share = (c: number) =>
    data.revenueCents > 0
      ? Math.max(0, Math.min(100, (c / data.revenueCents) * 100))
      : 0;
  const loss = data.profitCents < 0;
  return (
    <Card>
      <CardHeader
        title={data.estimated ? "Profit (estimate)" : "Profit"}
        description={
          data.estimated
            ? "Based on today's pay rates. Final once the job is done."
            : undefined
        }
        actions={
          categories && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setAdding(true)}
            >
              <Plus /> Cost
            </Button>
          )
        }
      />
      <CardBody className="space-y-4 text-body">
        <div>
          <p
            className={cn(
              "text-figure font-semibold leading-none tabular",
              loss ? "text-danger" : "text-success",
            )}
          >
            {formatMoney(data.profitCents)}
          </p>
          <p className="mt-1 text-muted-foreground">
            {data.marginPct == null
              ? "No price on this job yet"
              : `${data.marginPct}% margin on ${formatMoney(data.revenueCents)}`}
          </p>
        </div>
        {data.revenueCents > 0 && (
          <div
            className="flex h-2 overflow-hidden rounded-full bg-surface-2"
            aria-hidden
          >
            <div
              className="bg-warning"
              style={{ width: `${share(data.labourCents)}%` }}
            />
            <div
              className="ml-0.5 bg-danger/70"
              style={{ width: `${share(data.expenseCents)}%` }}
            />
            <div className="ml-0.5 flex-1 bg-success" />
          </div>
        )}
        <dl className="space-y-1.5">
          <div className="flex justify-between">
            <dt>Job price (before tax)</dt>
            <dd className="tabular">{formatMoney(data.revenueCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-warning" aria-hidden />{" "}
              Crew pay and commission
            </dt>
            <dd className="tabular">{data.labourCents ? "−" : ""}{formatMoney(data.labourCents)}</dd>
          </div>
          {data.labour.map((p) => (
            <div
              key={p.userId}
              className="flex justify-between pl-3.5 text-small text-muted-foreground"
            >
              <dt>
                {p.name}: {p.lines.map((l) => l.label).join(" + ")}
              </dt>
              <dd className="tabular">{formatMoney(p.cents)}</dd>
            </div>
          ))}
          <div className="flex justify-between">
            <dt className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-danger/70" aria-hidden />{" "}
              Job costs
            </dt>
            <dd className="tabular">−{formatMoney(data.expenseCents)}</dd>
          </div>
          {data.expenses.map((e) => (
            <div
              key={e.id}
              className="flex justify-between pl-3.5 text-small text-muted-foreground"
            >
              <dt className="truncate">
                {e.vendor}
                {e.description ? `: ${e.description}` : ""}
              </dt>
              <dd className="tabular">{formatMoney(e.amountCents)}</dd>
            </div>
          ))}
        </dl>
        {data.onSite && (
          <p className="flex items-center gap-1.5 text-small text-muted-foreground">
            <MapPinCheck
              className={cn(
                "size-3.5",
                data.onSite.gps === "verified"
                  ? "text-success"
                  : "text-subtle-foreground",
              )}
              aria-hidden
            />
            {Math.floor(data.onSite.minutes / 60)} h {data.onSite.minutes % 60}{" "}
            min on site
            {data.onSite.gps === "verified"
              ? ", GPS checked at the house"
              : data.onSite.gps === "away"
                ? ", but the phone wasn't at the house"
                : ""}
          </p>
        )}
        {data.missingRates.length > 0 && (
          <p className="text-small text-warning-text">
            No pay rate set for {data.missingRates.join(", ")}. Add one on their
            team page so pay comes off the profit.
          </p>
        )}
      </CardBody>
      {categories && (
        <Dialog open={adding} onOpenChange={setAdding}>
          <DialogContent title="Add a job cost">
            <ActionForm
              action={saveExpenseAction}
              onSuccess={() => setAdding(false)}
            >
              <DialogBody className="grid gap-3 sm:grid-cols-2">
                <FormError />
                <input type="hidden" name="jobId" value={jobId} />
                <input type="hidden" name="tax" value="0" />
                <TextField
                  name="vendor"
                  label="Paid to"
                  required
                  placeholder="Home Depot"
                />
                <TextField
                  name="amount"
                  label="Amount before tax ($)"
                  inputMode="decimal"
                  required
                />
                <SelectField
                  name="categoryId"
                  label="Category"
                  required
                  defaultValue={categories[0]?.id}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  name="incurredOn"
                  label="Date"
                  type="date"
                  defaultValue={today}
                  required
                />
                <TextField
                  name="description"
                  label="What was it for?"
                  className="sm:col-span-2"
                />
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setAdding(false)}
                >
                  Cancel
                </Button>
                <SubmitButton>Add cost</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
