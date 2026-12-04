"use client";
import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { CHANGE_KINDS, changeDollars, type BusinessFacts, type ChangeKind, type PlannedChange } from "@/lib/forecast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { saveGrowthPlanAction } from "./actions";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nextMonth = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Months closed for weather and planned changes (hires, trucks, price rises) that the 12-month forecast builds in. */
export function GrowthPlanEditor({ initial, facts, canEdit }: { initial: { closedMonths: number[]; changes: PlannedChange[] }; facts: BusinessFacts; canEdit: boolean }) {
  const [closed, setClosed] = useState<number[]>(initial.closedMonths);
  // Changes saved as a bare percent are shown as their kind's plain question with its usual answer.
  const [changes, setChanges] = useState<PlannedChange[]>(() =>
    initial.changes.map((c) => (c.qty !== undefined && c.qty !== null ? c : { ...c, qty: c.kind === "price" ? Math.round(c.effect * 100) : CHANGE_KINDS.find((k) => k.kind === c.kind)!.qty })),
  );
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const touch = () => setDirty(true);

  const toggle = (m: number) => {
    setClosed((c) => (c.includes(m) ? c.filter((x) => x !== m) : [...c, m]));
    touch();
  };
  const update = (id: string, patch: Partial<PlannedChange>) => {
    setChanges((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    touch();
  };
  const add = () => {
    const k = CHANGE_KINDS[0];
    setChanges((cs) => [...cs, { id: crypto.randomUUID().slice(0, 8), month: nextMonth(), kind: k.kind, label: k.name, effect: k.effect, qty: k.qty }]);
    touch();
  };
  const save = () =>
    start(async () => {
      const r = await saveGrowthPlanAction({ closedMonths: closed, changes: changes.map(({ addCents: _, ...c }) => ({ ...c, effect: c.kind === "price" ? (c.qty ?? 0) / 100 : 0 })) });
      if (r.ok) {
        toast.success("Plan saved. The forecast on your dashboard now includes it.");
        setDirty(false);
      } else toast.error(r.message ?? "Couldn't save");
    });

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Closed for the season" description="Months you don't work, like winter. The forecast puts nothing in them and doesn't count past closed months against your growth." />
        <CardBody>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12" role="group" aria-label="Closed months">
            {MONTHS.map((name, i) => {
              const on = closed.includes(i + 1);
              return (
                <button
                  key={name}
                  type="button"
                  disabled={!canEdit}
                  aria-pressed={on}
                  onClick={() => toggle(i + 1)}
                  className={cn(
                    "h-11 rounded-lg border text-[13.5px] font-medium transition-colors active:scale-[0.97] motion-reduce:transform-none",
                    on ? "border-transparent bg-foreground text-background" : "border-border bg-surface text-foreground hover:bg-surface-2",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12.5px] text-muted-foreground">{closed.length ? `Closed: ${[...closed].sort((a, b) => a - b).map((m) => MONTHS[m - 1]).join(", ")}` : "Open all year."}</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="What's coming"
          description="Hires and other changes you're planning, in plain numbers: how many houses a new tech does a day, how many quotes a rep gives a week. Squall turns that into dollars with your average job and win rate, and adds it to the forecast from that month: half in the first month while they settle in, all of it after."
          actions={
            canEdit && (
              <Button variant="secondary" size="sm" onClick={add}>
                <Plus className="size-4" aria-hidden /> Add
              </Button>
            )
          }
        />
        {changes.length === 0 ? (
          <CardBody>
            <p className="text-[13.5px] text-muted-foreground">Nothing planned yet. Add something like &ldquo;August: hire a 2nd tech&rdquo; or &ldquo;Hire a sales rep&rdquo;.</p>
          </CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {changes.map((c) => (
              <li key={c.id} className="grid gap-2 px-5 py-3.5 sm:grid-cols-[9.5rem_11rem_minmax(0,1fr)_10rem_auto] sm:items-end">
                <label className="text-[12.5px] text-muted-foreground">
                  Month
                  <Input type="month" value={c.month} disabled={!canEdit} onChange={(e) => update(c.id, { month: e.target.value })} className="mt-1" />
                </label>
                <label className="text-[12.5px] text-muted-foreground">
                  What
                  <Select
                    value={c.kind}
                    disabled={!canEdit}
                    className="mt-1"
                    onChange={(e) => {
                      const k = CHANGE_KINDS.find((x) => x.kind === e.target.value)!;
                      const was = CHANGE_KINDS.find((x) => x.kind === c.kind)!;
                      // Swap in the new kind's usual lift and name, unless they'd typed their own.
                      update(c.id, { kind: k.kind as ChangeKind, effect: k.effect, qty: k.qty, label: c.label === was.name ? k.name : c.label });
                    }}
                  >
                    {CHANGE_KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="text-[12.5px] text-muted-foreground">
                  Note
                  <Input value={c.label} maxLength={80} disabled={!canEdit} onChange={(e) => update(c.id, { label: e.target.value })} placeholder="Hire 2nd tech" className="mt-1" />
                </label>
                <label className="text-[12.5px] text-muted-foreground">
                  {CHANGE_KINDS.find((x) => x.kind === c.kind)!.ask}
                  <span className="relative mt-1 block">
                    {c.kind === "other" && <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">$</span>}
                    <Input
                      type="number"
                      inputMode="decimal"
                      value={c.qty ?? 0}
                      disabled={!canEdit}
                      onChange={(e) => update(c.id, { qty: Number(e.target.value || 0) })}
                      className={cn("tabular", c.kind === "price" && "pr-7", c.kind === "other" && "pl-6")}
                      aria-label={CHANGE_KINDS.find((x) => x.kind === c.kind)!.ask}
                    />
                    {c.kind === "price" && <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">%</span>}
                  </span>
                  <span className="mt-1 block text-[12px] text-foreground">+{formatMoney(changeDollars(c.kind, c.qty ?? 0, facts), "CAD", { showCents: false })} a month</span>
                </label>
                {canEdit && (
                  <Button
                    variant="danger-ghost"
                    size="sm"
                    aria-label={`Remove ${c.label}`}
                    onClick={() => {
                      setChanges((cs) => cs.filter((x) => x.id !== c.id));
                      touch();
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          {dirty && <span className="text-[12.5px] text-muted-foreground">Unsaved changes</span>}
          <Button onClick={save} loading={pending} disabled={!dirty}>
            Save plan
          </Button>
        </div>
      )}
    </div>
  );
}
