"use client";
import { Checkbox } from "@/components/ui/switch";

/** Tick people off a list. Used wherever something can go to several of them. */
export function People({ id, label, owners, picked, onChange }: { id: string; label: string; owners: { id: string; name: string }[]; picked: string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-small font-medium">{label}</legend>
      <div className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {owners.map((o) => (
          <label key={o.id} htmlFor={`${id}-${o.id}`} className="flex min-h-10 items-center gap-2.5 px-3 text-body">
            <Checkbox id={`${id}-${o.id}`} checked={picked.includes(o.id)} onCheckedChange={(c) => onChange(c ? [...picked, o.id] : picked.filter((x) => x !== o.id))} />
            <span className="min-w-0 truncate">{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
