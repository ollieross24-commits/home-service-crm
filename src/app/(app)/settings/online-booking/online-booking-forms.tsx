"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { MAX_PER_DAY_LIMIT, ONLINE_WINDOW_CHOICES, windowLabel } from "@/lib/booking-windows";
import { addBookingBlockAction, removeBookingBlockAction, saveOnlineBookingAction } from "../actions";

const choiceLabel = (m: number) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${Math.floor(m / 60)}½ hours`);

/** What a customer would see for the first windows of a day that opens at 9, so the setting isn't abstract. */
function example(windowMinutes: number, perDay: number) {
  const first = Date.UTC(2030, 0, 7, 9, 0);
  const gap = windowMinutes * 60_000;
  const spread = Math.max(1, perDay);
  return Array.from({ length: Math.min(spread, 3) }, (_, i) => windowLabel(new Date(first + i * gap * 2), windowMinutes, "UTC")).join("  ·  ");
}

export function OnlineBookingForm({ windowMinutes, maxPerDay, canEdit }: { windowMinutes: number; maxPerDay: number; canEdit: boolean }) {
  const [win, setWin] = useState(String(windowMinutes));
  const [perDay, setPerDay] = useState(String(maxPerDay));
  return (
    <ActionForm action={saveOnlineBookingAction}>
      <Card>
        <CardHeader
          title="Online booking"
          description="Customers don't book a time on the dot. They ask for an arrival window, and you confirm it, change it, or say no."
        />
        <CardBody className="space-y-4">
          <FormError />
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <legend className="sr-only">How online booking looks</legend>
            <SelectField name="windowMinutes" label="Arrival window" value={win} onChange={(e) => setWin(e.target.value)} hint="You arrive any time inside it. A longer window gives you more room.">
              {ONLINE_WINDOW_CHOICES.map((m) => (
                <option key={m} value={m}>
                  {choiceLabel(m)}
                </option>
              ))}
            </SelectField>
            <TextField
              name="maxPerDay"
              label="Times shown per day (at most)"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_PER_DAY_LIMIT}
              step={1}
              value={perDay}
              onChange={(e) => setPerDay(e.target.value)}
              hint="Even with a wide open calendar a customer sees only this many, so you never look empty. A full day shows as fully booked."
            />
          </fieldset>
          <p className="rounded-md bg-surface-2 px-3 py-2 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">A customer sees: </span>
            {example(Number(win) || 120, Number(perDay) || 1)}
          </p>
          <p className="text-[13px] text-muted-foreground">
            Business hours and closed days come from <Link href="/settings/hours" className="text-primary hover:underline">Hours &amp; holidays</Link>. How far ahead someone must book is under{" "}
            <Link href="/settings/operations" className="text-primary hover:underline">Scheduling &amp; billing</Link>.
          </p>
        </CardBody>
        {canEdit && (
          <CardFooter>
            <SubmitButton>Save</SubmitButton>
          </CardFooter>
        )}
      </Card>
    </ActionForm>
  );
}

type Block = { id: string; dateFrom: string; dateTo: string; startMinute: number | null; endMinute: number | null; note: string | null };

const clock = (m: number) => format(new Date(2000, 0, 1, Math.floor(m / 60), m % 60), "h:mm a");
function describe(b: Block) {
  const day = b.dateFrom === b.dateTo ? format(parseISO(b.dateFrom), "EEE, MMM d") : `${format(parseISO(b.dateFrom), "MMM d")} to ${format(parseISO(b.dateTo), "MMM d")}`;
  const time = b.startMinute == null || b.endMinute == null ? "All day" : `${clock(b.startMinute)} – ${clock(b.endMinute)}`;
  return { day, time };
}

export function BlocksCard({ blocks, today, canEdit }: { blocks: Block[]; today: string; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [part, setPart] = useState(false);
  const remove = (id: string) =>
    start(async () => {
      const r = await removeBookingBlockAction(id);
      if (r.ok) toast.success(r.message ?? "Removed");
      else toast.error(r.message ?? "Couldn't remove it");
      router.refresh();
    });
  return (
    <Card>
      <CardHeader
        title="Days and times off"
        description="Customers see these as fully booked. Jobs you've already booked aren't touched. You can still book these times yourself."
      />
      <CardBody className="space-y-4">
        {canEdit && (
          <ActionForm action={addBookingBlockAction} resetOnSuccess className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <TextField name="dateFrom" label="From" type="date" min={today} required className="w-44" />
              <TextField name="dateTo" label="Through (optional)" type="date" min={today} className="w-44" hint="Leave blank for one day." />
              <TextField name="note" label="Note (only you see it)" placeholder="e.g. Away, dentist, truck repair" maxLength={120} className="min-w-48 flex-1" />
            </div>
            <label className="flex items-center gap-3 text-[14px]">
              <Switch checked={part} onCheckedChange={setPart} />
              Only part of the day
            </label>
            <input type="hidden" name="part" value={part ? "on" : ""} />
            {part && (
              <div className="flex flex-wrap items-end gap-2">
                <TextField name="startTime" label="From time" type="time" required className="w-36" />
                <TextField name="endTime" label="Until" type="time" required className="w-36" />
              </div>
            )}
            <FormError />
            <SubmitButton variant="secondary">Block it off</SubmitButton>
          </ActionForm>
        )}
        {blocks.length === 0 ? (
          <EmptyState icon={<CalendarOff />} title="Nothing blocked" description="Add a day or a stretch of hours you don't want customers booking." />
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {blocks.map((b) => {
              const d = describe(b);
              return (
                <li key={b.id} className="flex items-center gap-3 px-3 py-2 text-[13.5px]">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{d.day}</span> <span className="text-muted-foreground">· {d.time}</span>
                    {b.note && <span className="block truncate text-[12.5px] text-muted-foreground">{b.note}</span>}
                  </span>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove block for ${d.day}`} disabled={pending} onClick={() => remove(b.id)}>
                      <Trash2 />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
