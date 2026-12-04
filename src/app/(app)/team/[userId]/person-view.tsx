"use client";
import Link from "next/link";
import { PROVINCES } from "@/lib/provinces";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import {
  availabilityAction,
  decideTimeOffAction,
  endRateAction,
  saveProfileAction,
  setRateAction,
  timeOffAction,
} from "./actions";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const KIND_LABEL: Record<string, string> = {
  hourly: "Hourly",
  per_job: "Per job",
  job_percent: "% of job (split across crew)",
  commission_percent: "Sales commission %",
  minimum_hourly: "Guaranteed wage (pays the greater)",
};

type Profile = {
  province: string;
  employeeNumber: string | null;
  hireDate: string | null;
  birthDate: string | null;
  hasSin: boolean;
  sin: string | null;
  sinLast3: string | null;
  td1Federal: number | null;
  td1Provincial: number | null;
  additionalTax: number;
  cppExempt: boolean;
  eiExempt: boolean;
  vacationBps: number | null;
};
type Rate = {
  id: string;
  kind: string;
  amount: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
};

const dollars = (c: number | null | undefined) =>
  c === null || c === undefined ? "" : (c / 100).toFixed(2);
const rateText = (r: Rate) =>
  r.kind === "hourly" || r.kind === "minimum_hourly"
    ? `${formatMoney(r.amount)}/h`
    : r.kind === "per_job"
      ? `${formatMoney(r.amount)}/job`
      : `${(r.amount / 100).toFixed(2)}%`;

export function PersonView(props: {
  userId: string;
  self: boolean;
  today: string;
  perms: {
    manager: boolean;
    payrollRun: boolean;
    sensitive: boolean;
    teamManage: boolean;
    seeProfile: boolean;
    seeRates: boolean;
  };
  profile: Profile | null;
  rates: Rate[];
  availability: { weekday: number; start: string; end: string }[];
  timeOff: {
    id: string;
    startsOn: string;
    endsOn: string;
    reason: string | null;
    status: string;
  }[];
}) {
  const { userId, perms, profile: p } = props;
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ ok: boolean | null; message?: string }>) =>
    start(async () => {
      const r = await fn();
      r.ok ? toast.success(r.message) : toast.error(r.message ?? "Failed");
      router.refresh();
    });
  const [kind, setKind] = useState("hourly");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {perms.seeProfile && (
        <Card className="lg:col-span-2">
          <CardHeader
            title="Employment and tax"
            description="Province of employment decides which tax and employment-standards rules apply. SIN and TD1 amounts are needed for payroll."
          />
          <CardBody>
            <ActionForm action={saveProfileAction}>
              <FormError />
              <input type="hidden" name="userId" value={userId} />
              <div className="grid gap-3 sm:grid-cols-3">
                <SelectField
                  name="province"
                  label="Province of employment"
                  defaultValue={p?.province ?? "PE"}
                  required
                >
                  {PROVINCES.map(([c, n]) => (
                    <option key={c} value={c}>
                      {n}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  name="sin"
                  label="Social Insurance Number"
                  placeholder={
                    p?.hasSin ? (p.sin ?? `••• ••• ${p.sinLast3}`) : "9 digits"
                  }
                  autoComplete="off"
                  hint={
                    p?.hasSin
                      ? "On file (encrypted). Enter a new one to replace it."
                      : "Stored encrypted."
                  }
                />
                <TextField
                  name="td1Federal"
                  label="TD1 federal claim ($)"
                  inputMode="decimal"
                  defaultValue={dollars(p?.td1Federal)}
                  hint="Leave blank for the basic personal amount"
                />
                <TextField
                  name="td1Provincial"
                  label="TD1 provincial claim ($)"
                  inputMode="decimal"
                  defaultValue={dollars(p?.td1Provincial)}
                  hint="Leave blank for the basic personal amount"
                />
                {perms.manager ? (
                  <>
                    <TextField
                      name="employeeNumber"
                      label="Employee number"
                      defaultValue={p?.employeeNumber ?? ""}
                    />
                    <TextField
                      name="hireDate"
                      label="Hire date"
                      type="date"
                      defaultValue={p?.hireDate ?? ""}
                      hint="Sets vacation pay by years of service"
                    />
                    <TextField
                      name="birthDate"
                      label="Birth date"
                      type="date"
                      defaultValue={p?.birthDate ?? ""}
                    />
                    <TextField
                      name="additionalTax"
                      label="Extra tax per pay ($)"
                      inputMode="decimal"
                      defaultValue={dollars(p?.additionalTax ?? 0)}
                    />
                    <TextField
                      name="vacationPercent"
                      label="Vacation pay % override"
                      inputMode="decimal"
                      defaultValue={
                        p?.vacationBps !== null && p?.vacationBps !== undefined
                          ? (p.vacationBps / 100).toString()
                          : ""
                      }
                      hint="Blank uses the provincial minimum"
                    />
                    <div className="flex flex-col justify-end gap-2 pb-1 text-[13.5px]">
                      <label className="flex items-center gap-2">
                        <Checkbox
                          name="cppExempt"
                          defaultChecked={p?.cppExempt}
                        />{" "}
                        CPP exempt
                      </label>
                      <label className="flex items-center gap-2">
                        <Checkbox
                          name="eiExempt"
                          defaultChecked={p?.eiExempt}
                        />{" "}
                        EI exempt
                      </label>
                    </div>
                  </>
                ) : null}
              </div>
              <div className="mt-3 flex justify-end">
                <SubmitButton>Save</SubmitButton>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}

      {perms.seeRates && (
        <Card>
          <CardHeader
            title="Pay"
            description="Rates are never overwritten: a new rate starts on its date and past pay keeps the old one."
          />
          {props.rates.length === 0 ? (
            <EmptyState title="No pay rate set" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Type</TH>
                  <TH className="text-right">Rate</TH>
                  <TH>From</TH>
                  <TH>To</TH>
                  {perms.payrollRun && <TH className="w-1" />}
                </TR>
              </THead>
              <TBody>
                {props.rates.map((r) => (
                  <TR key={r.id}>
                    <TD>{KIND_LABEL[r.kind]}</TD>
                    <TD className="text-right tabular font-medium">
                      {rateText(r)}
                    </TD>
                    <TD className="tabular">{r.effectiveFrom}</TD>
                    <TD className="tabular">
                      {r.effectiveTo ?? <Badge tone="success">current</Badge>}
                    </TD>
                    {perms.payrollRun && (
                      <TD>
                        {!r.effectiveTo && (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={pending}
                            onClick={() => {
                              const d = prompt(
                                "Last day for this rate is the day before (YYYY-MM-DD):",
                                props.today,
                              );
                              if (d) act(() => endRateAction(userId, r.id, d));
                            }}
                          >
                            End
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          {perms.payrollRun && (
            <CardBody className="border-t border-border">
              <ActionForm action={setRateAction} resetOnSuccess>
                <FormError />
                <input type="hidden" name="userId" value={userId} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <SelectField
                    name="kind"
                    label="Type"
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                  >
                    {Object.entries(KIND_LABEL).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </SelectField>
                  <TextField
                    name="amount"
                    label={
                      kind === "hourly" || kind === "minimum_hourly"
                        ? "$ per hour"
                        : kind === "per_job"
                          ? "$ per job"
                          : "Percent"
                    }
                    inputMode="decimal"
                    required
                  />
                  <TextField
                    name="effectiveFrom"
                    label="Starts"
                    type="date"
                    defaultValue={props.today}
                    required
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <SubmitButton>Set rate</SubmitButton>
                </div>
              </ActionForm>
            </CardBody>
          )}
        </Card>
      )}

      {(props.self || perms.teamManage) && (
        <Card>
          <CardHeader
            title="Availability"
            description="When this person can usually work."
            actions={
              <Link href={props.self ? "/availability?view=me" : `/availability?person=${userId}`} className="text-[13px] font-medium text-primary hover:underline">
                Pick specific days
              </Link>
            }
          />
          <CardBody>
            <ActionForm action={availabilityAction}>
              <FormError />
              <input type="hidden" name="userId" value={userId} />
              <div className="space-y-2">
                {DAYS.map((d, i) => {
                  const a = props.availability.find((x) => x.weekday === i);
                  return (
                    <div
                      key={d}
                      className="flex items-center gap-2 text-[13.5px]"
                    >
                      <label className="flex w-32 items-center gap-2">
                        <Checkbox
                          name={`on${i}`}
                          defaultChecked={!!a}
                          aria-label={`Available ${d}`}
                        />{" "}
                        {d}
                      </label>
                      <input
                        type="time"
                        name={`start${i}`}
                        aria-label={`${d} start`}
                        defaultValue={a?.start ?? "08:00"}
                        className="h-8 rounded-md border border-border bg-surface px-2"
                      />
                      <span>–</span>
                      <input
                        type="time"
                        name={`end${i}`}
                        aria-label={`${d} end`}
                        defaultValue={a?.end ?? "17:00"}
                        className="h-8 rounded-md border border-border bg-surface px-2"
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex justify-end">
                <SubmitButton>Save availability</SubmitButton>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}

      {(props.self || perms.teamManage) && (
        <Card className="lg:col-span-2">
          <CardHeader title="Time off" />
          {props.timeOff.length > 0 && (
            <Table>
              <THead>
                <TR>
                  <TH>Dates</TH>
                  <TH>Reason</TH>
                  <TH>Status</TH>
                  {perms.teamManage && <TH className="w-1" />}
                </TR>
              </THead>
              <TBody>
                {props.timeOff.map((t) => (
                  <TR key={t.id}>
                    <TD className="tabular">
                      {t.startsOn}
                      {t.endsOn !== t.startsOn ? ` – ${t.endsOn}` : ""}
                    </TD>
                    <TD>{t.reason ?? "—"}</TD>
                    <TD>
                      <Badge
                        tone={
                          t.status === "approved"
                            ? "success"
                            : t.status === "declined"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {t.status}
                      </Badge>
                    </TD>
                    {perms.teamManage && (
                      <TD className="whitespace-nowrap">
                        {t.status === "requested" && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={pending}
                              onClick={() =>
                                act(() =>
                                  decideTimeOffAction(userId, t.id, true),
                                )
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={pending}
                              onClick={() =>
                                act(() =>
                                  decideTimeOffAction(userId, t.id, false),
                                )
                              }
                            >
                              Decline
                            </Button>
                          </>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          <CardBody
            className={props.timeOff.length ? "border-t border-border" : ""}
          >
            <ActionForm action={timeOffAction} resetOnSuccess>
              <FormError />
              <input type="hidden" name="userId" value={userId} />
              <div className="grid gap-3 sm:grid-cols-4">
                <TextField name="startsOn" label="From" type="date" required />
                <TextField name="endsOn" label="To" type="date" required />
                <TextField
                  name="reason"
                  label="Reason"
                  className="sm:col-span-2"
                />
              </div>
              <div className="mt-3 flex justify-end">
                <SubmitButton>
                  {perms.teamManage ? "Add time off" : "Request time off"}
                </SubmitButton>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
