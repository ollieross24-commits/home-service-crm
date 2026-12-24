"use client";
import { useState } from "react";
import { Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { BATCH_EVERY, batchInput, batchTimes, type BatchEvery, type Batches } from "@/lib/batches";
import { formatInTz } from "@/lib/dates";

export type BatchDraft = { size: string; every: BatchEvery; working: boolean };
/** Null while what's typed can't be sent. */
export const readBatches = (d: BatchDraft): Batches | null => batchInput.safeParse(d).data ?? null;

/** Some at a time instead of everybody at once, and when the last of them is up. */
export function BatchField({ id, label, value, onChange, people, from, tz }: { id: string; label: string; value: BatchDraft | null; onChange: (v: BatchDraft | null) => void; people: number; /** When the first ones go. Null is now. */ from: string | null; tz: string }) {
  const [now] = useState(() => new Date());
  const plan = value && readBatches(value);
  const times = plan && people ? batchTimes(from ? new Date(from) : now, people, plan, tz) : [];
  const day = (d: Date) => formatInTz(d, tz, "EEE MMM d, h:mm a");
  return (
    <div className="space-y-2">
      <label className="flex w-fit items-center gap-2 text-[13.5px]">
        <Checkbox checked={value !== null} onCheckedChange={(c) => onChange(c ? { size: "25", every: "1h", working: true } : null)} />
        {label}
      </label>
      {value && (
        <div className="space-y-2.5 pl-6">
          <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
            <Input id={`${id}-size`} aria-label="How many at a time" inputMode="numeric" className="w-16 tabular-nums" value={value.size} onChange={(e) => onChange({ ...value, size: e.target.value.replace(/\D/g, "").slice(0, 4) })} aria-invalid={!plan} aria-describedby={`${id}-when`} />
            <span>people every</span>
            <Select aria-label="How often" className="w-32" value={value.every} onChange={(e) => onChange({ ...value, every: e.target.value as BatchEvery })}>
              {(Object.keys(BATCH_EVERY) as BatchEvery[]).map((k) => (
                <option key={k} value={k}>
                  {BATCH_EVERY[k]}
                </option>
              ))}
            </Select>
          </div>
          <label className="flex w-fit items-center gap-2 text-[13.5px]">
            <Checkbox checked={value.working} onCheckedChange={(c) => onChange({ ...value, working: c === true })} />
            Only Monday to Friday, 9 to 5
          </label>
          <p id={`${id}-when`} aria-live="polite" className="text-[12.5px] text-muted-foreground">
            {!plan ? "Choose between 1 and 1,000 people at a time." : !times.length ? "" : times.length === 1 ? `Everybody fits in one batch, ${from || times[0] > now ? day(times[0]) : "right away"}.` : `${times.length} batches. The first goes ${from || times[0] > now ? day(times[0]) : "right away"}, the last ${day(times.at(-1)!)}.`}
          </p>
        </div>
      )}
    </div>
  );
}
