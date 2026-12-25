"use client";
import { Select } from "@/components/ui/input";
import { TASK_EVERY, TASK_EVERY_KEYS, type TaskEvery } from "@/lib/repeats";
import { cn } from "@/lib/utils";

/** How often a to-do comes back. Shown once it has a date to count from. */
export function RepeatSelect({ value, onChange, small, className }: { value: TaskEvery | ""; onChange: (v: TaskEvery | "") => void; small?: boolean; className?: string }) {
  return (
    <Select aria-label="Repeat" value={value} onChange={(e) => onChange(e.target.value as TaskEvery | "")} className={cn(small && "h-7 px-2 text-[12.5px]", className)}>
      <option value="">Doesn&apos;t repeat</option>
      {TASK_EVERY_KEYS.map((k) => (
        <option key={k} value={k}>
          {TASK_EVERY[k]}
        </option>
      ))}
    </Select>
  );
}
