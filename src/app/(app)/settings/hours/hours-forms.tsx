"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { addHolidayAction, addStatutoryAction, removeHolidayAction, saveHoursAction } from "../actions";

const DAYS = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
] as const;

type Hours = Record<string, { open: string; close: string } | null>;

export function HoursForm({ hours, canEdit }: { hours: Hours; canEdit: boolean }) {
  const [open, setOpen] = useState<Record<string, boolean>>(Object.fromEntries(DAYS.map(([d]) => [d, !!hours[d]])));
  return (
    <ActionForm action={saveHoursAction}>
      <Card>
        <CardHeader title="Business hours" description="Jobs can only be booked inside these hours. Customers see them when self-booking." />
        <CardBody className="space-y-2">
          <FormError />
          {DAYS.map(([d, label]) => (
            <div key={d} className="flex flex-wrap items-center gap-3 py-1">
              <label className="flex w-36 items-center gap-2.5 text-[13.5px]">
                <Switch checked={open[d]} disabled={!canEdit} onCheckedChange={(v) => setOpen((o) => ({ ...o, [d]: v }))} aria-label={`${label} open`} />
                {label}
              </label>
              {open[d] && <input type="hidden" name={`${d}_open_flag`} value="on" />}
              {open[d] ? (
                <div className="flex items-center gap-2">
                  <Input type="time" name={`${d}_open`} defaultValue={hours[d]?.open ?? "08:00"} step={1800} className="w-32" disabled={!canEdit} aria-label={`${label} opens`} />
                  <span className="text-muted-foreground">to</span>
                  <Input type="time" name={`${d}_close`} defaultValue={hours[d]?.close ?? "17:00"} step={1800} className="w-32" disabled={!canEdit} aria-label={`${label} closes`} />
                </div>
              ) : (
                <span className="text-[13px] text-muted-foreground">Closed</span>
              )}
            </div>
          ))}
        </CardBody>
        {canEdit && (
          <CardFooter>
            <SubmitButton>Save hours</SubmitButton>
          </CardFooter>
        )}
      </Card>
    </ActionForm>
  );
}

export function HolidaysCard({
  holidays,
  canEdit,
  statutoryAvailable,
  province,
  years,
}: {
  holidays: { id: string; date: string; name: string }[];
  canEdit: boolean;
  statutoryAvailable: boolean;
  province: string;
  years: number[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "Failed");
      router.refresh();
    });
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = holidays.filter((h) => h.date >= today);
  const past = holidays.filter((h) => h.date < today);

  return (
    <Card>
      <CardHeader
        title="Holidays & closed days"
        description="No jobs can be booked on these dates."
        actions={
          canEdit &&
          statutoryAvailable &&
          years.map((y) => (
            <Button key={y} size="sm" variant="secondary" disabled={pending} onClick={() => run(() => addStatutoryAction(y))}>
              <CalendarPlus /> {province} stat holidays {y}
            </Button>
          ))
        }
      />
      <CardBody className="space-y-4">
        {canEdit && (
          <ActionForm action={addHolidayAction} resetOnSuccess className="flex flex-wrap items-end gap-2">
            <TextField name="date" label="Date" type="date" required className="w-44" />
            <TextField name="name" label="Name" placeholder="e.g. Staff day off" required className="min-w-48 flex-1" />
            <SubmitButton variant="secondary">Add closed day</SubmitButton>
          </ActionForm>
        )}
        {holidays.length === 0 ? (
          <EmptyState title="No holidays yet" description="Add your province's statutory holidays or your own closed days." />
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {[...upcoming, ...past].map((h) => (
              <li key={h.id} className={`flex items-center gap-3 px-3 py-2 text-[13.5px] ${h.date < today ? "opacity-50" : ""}`}>
                <span className="w-32 tabular text-muted-foreground">{format(parseISO(h.date), "EEE, MMM d, yyyy")}</span>
                <span className="flex-1">{h.name}</span>
                {canEdit && (
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${h.name}`} disabled={pending} onClick={() => run(() => removeHolidayAction(h.id))}>
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
