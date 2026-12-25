"use client";

/** For a meeting that repeats: change this one, or the ones after it too. Shows nothing when none come after. */
export function WhichOnes({ after, rest, onChange }: { after: number; rest: boolean; onChange: (rest: boolean) => void }) {
  if (!after) return null;
  return (
    <fieldset className="space-y-1 text-[14px]">
      <legend className="sr-only">Which ones</legend>
      {([[false, "Only this one"], [true, after === 1 ? "This one and the one after it" : `This one and the ${after} after it`]] as const).map(([v, label]) => (
        <label key={label} className="flex min-h-9 cursor-pointer items-center gap-2.5">
          <input type="radio" name="which-ones" checked={rest === v} onChange={() => onChange(v)} className="size-4 accent-[var(--primary)]" />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
