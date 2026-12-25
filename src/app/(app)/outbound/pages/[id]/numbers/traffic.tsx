"use client";
import { useState } from "react";
import { Columns } from "@/components/charts/columns";
import { Card, CardBody } from "@/components/ui/card";
import { bucketLabel, change, type ReportDays } from "@/lib/outbound-reports";
import { share } from "@/lib/page-numbers";
import { cn } from "@/lib/utils";

type Counts = { visits: number; filled: number };
const TABS = [
  { key: "visits", label: "Visits" },
  { key: "filled", label: "Filled in" },
] as const;

/** Visits and answers over time. The totals switch what the chart shows. */
export function Traffic({ now, before, buckets, days, hasForm }: { now: Counts; before: Counts; buckets: (Counts & { key: string; to: string })[]; days: ReportDays; hasForm: boolean }) {
  const [tab, setTab] = useState<keyof Counts>("visits");
  const rate = share(now.filled, now.visits);
  return (
    <Card>
      <div className="flex flex-wrap border-b border-border">
        <div role="group" aria-label="What to chart" className="flex w-full sm:w-auto sm:flex-1">
          {TABS.filter((t) => hasForm || t.key === "visits").map((t) => {
            const c = change(now[t.key], before[t.key]);
            return (
              <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)} className={cn("min-w-0 flex-1 border-b-2 px-5 py-4 text-left hover:bg-surface-2/50 sm:max-w-52", tab === t.key ? "border-primary" : "border-transparent")}>
                <span className={cn("block text-[13px]", tab === t.key ? "text-foreground" : "text-muted-foreground")}>{t.label}</span>
                <span className="mt-0.5 block text-[24px] font-semibold leading-8 tabular-nums">{now[t.key].toLocaleString("en-CA")}</span>
                <span className={cn("block text-[12.5px]", c ? (c.up ? "text-success" : "text-danger") : "text-muted-foreground")}>{c ? c.text : now[t.key] === before[t.key] ? "No change" : "None before"}</span>
              </button>
            );
          })}
        </div>
        {hasForm && rate && (
          <p className="w-full border-t border-border px-5 py-3 text-[13.5px] text-muted-foreground sm:w-auto sm:self-center sm:border-t-0">
            <span className="font-semibold text-foreground">{rate}</span> of visits fill it in
          </p>
        )}
      </div>
      <CardBody>
        {buckets.every((b) => !b[tab]) ? (
          <p className="grid h-52 place-items-center text-[13.5px] text-muted-foreground">Nothing in the last {days} days.</p>
        ) : (
          <Columns
            key={tab}
            name={TABS.find((t) => t.key === tab)!.label}
            format={(v) => v.toLocaleString("en-CA")}
            rows={buckets.map((b) => ({ key: b.key, label: bucketLabel({ from: b.key, to: b.to }, days), short: bucketLabel({ from: b.key, to: b.to }, days, true), value: b[tab], extra: tab === "visits" && hasForm && b.visits ? `${b.filled} filled in` : undefined }))}
          />
        )}
        <p className="mt-4 text-[13px] text-muted-foreground">A visit is counted each time a person opens the page. Search engines and link previews are left out, and nothing about the person is kept. Changes are against the {days} days before.</p>
      </CardBody>
    </Card>
  );
}
