"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Input, Label, Select } from "@/components/ui/input";

type Option = { value: string; label: string };
export type Filters = { who: string; kind: string; action: string; from: string; to: string };

export function HistoryFilters({ value: loaded, team, kinds, actions, today }: { value: Filters; team: Option[]; kinds: Option[]; actions: Option[]; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // What's picked counts right away, so a second pick while the first is still loading adds to it.
  const [value, setValue] = useState(loaded);
  const [seen, setSeen] = useState(loaded);
  if (!pending && (Object.keys(loaded) as (keyof Filters)[]).some((k) => loaded[k] !== seen[k])) {
    setSeen(loaded);
    setValue(loaded);
  }
  const go = (patch: Partial<Filters>) => {
    const now = { ...value, ...patch };
    setValue(now);
    // A year that's still being typed: 0002, 0020.
    if ([now.from, now.to].some((d) => d && d < "2000")) return;
    const next = Object.entries(now).filter(([k, v]) => v && !(k === "who" && v === "people"));
    start(() => router.replace(`/settings/audit${next.length ? `?${new URLSearchParams(next)}` : ""}`, { scroll: false }));
  };
  const pick = (k: keyof Filters, label: string, options: Option[], className = "") => (
    <div className={className}>
      <Label htmlFor={`history-${k}`}>{label}</Label>
      <Select id={`history-${k}`} className="mt-1" value={value[k]} onChange={(e) => go({ [k]: e.target.value })}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
  const day = (k: "from" | "to", label: string) => (
    <div>
      <Label htmlFor={`history-${k}`}>{label}</Label>
      <Input id={`history-${k}`} type="date" className="mt-1" value={value[k]} max={today} onChange={(e) => go({ [k]: e.target.value })} />
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-3 border-b border-border px-5 py-4 lg:grid-cols-[1.3fr_1.3fr_1.1fr_1fr_1fr]" aria-busy={pending}>
      {pick("who", "Who", [{ value: "people", label: "Everyone on the team" }, ...team, { value: "auto", label: "Nobody (automatic)" }, { value: "all", label: "People and automatic" }], "col-span-2 lg:col-span-1")}
      {pick("kind", "About", [{ value: "", label: "Everything" }, ...kinds])}
      {pick("action", "What happened", [{ value: "", label: "Anything" }, ...actions])}
      {day("from", "From")}
      {day("to", "To")}
    </div>
  );
}
