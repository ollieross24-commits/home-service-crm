"use client";
import { useState } from "react";
import { Columns } from "@/components/charts/columns";
import { Card, CardBody } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { bucketLabel, change, type ReportDays } from "@/lib/outbound-reports";
import { cn } from "@/lib/utils";

export type Totals = { calls: number; reached: number; meetings: number; added: number; won: number; monthly: number; setup: number };
const TABS = [
  { key: "calls", label: "Calls", name: "Calls made" },
  { key: "meetings", label: "Meetings", name: "Meetings booked" },
  { key: "added", label: "New prospects", name: "New prospects" },
  { key: "won", label: "Clients won", name: "Clients won" },
  { key: "monthly", label: "Monthly value won", name: "Monthly value won" },
] as const;

/** The totals are also the switch for the chart under them. */
export function Overview({ now, before, buckets, days, currency, daysToWin }: { now: Totals; before: Totals; buckets: (Totals & { key: string; to: string })[]; days: ReportDays; currency: string; daysToWin: number | null }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("calls");
  const money = (v: number) => formatMoney(v, currency, { showCents: false });
  const show = (k: keyof Totals, v: number) => (k === "monthly" ? money(v) : v.toLocaleString("en-CA"));
  const t = TABS.find((x) => x.key === tab)!;
  const note = {
    calls: now.calls ? `You reached ${Math.round((now.reached / now.calls) * 100)}% of the people you called.` : null,
    meetings: now.calls && now.meetings ? `${((now.meetings / now.calls) * 100).toFixed(1)} meetings for every 100 calls.` : null,
    added: null,
    won: daysToWin !== null ? `Half were won within ${daysToWin === 0 ? "a day" : `${daysToWin} ${daysToWin === 1 ? "day" : "days"}`} of being added.` : null,
    monthly: now.setup ? `Plus ${money(now.setup)} in one-time fees.` : null,
  }[tab];
  return (
    <Card>
      <div role="group" aria-label="What to chart" className="flex overflow-x-auto border-b border-border [scrollbar-width:none]">
        {TABS.map((x) => {
          const c = change(now[x.key], before[x.key]);
          return (
            <button key={x.key} type="button" aria-pressed={tab === x.key} onClick={() => setTab(x.key)} className={cn("min-w-36 flex-1 shrink-0 border-b-2 px-5 py-4 text-left hover:bg-surface-2/50", tab === x.key ? "border-primary" : "border-transparent")}>
              <span className={cn("block text-[13px]", tab === x.key ? "text-foreground" : "text-muted-foreground")}>{x.label}</span>
              <span className="mt-0.5 block text-[24px] font-semibold leading-8">{show(x.key, now[x.key])}</span>
              <span className={cn("block text-[12.5px]", c ? (c.up ? "text-success" : "text-danger") : "text-muted-foreground")}>{c ? c.text : now[x.key] === before[x.key] ? "No change" : "None before"}</span>
            </button>
          );
        })}
      </div>
      <CardBody>
        {buckets.every((b) => !b[tab]) ? (
          <p className="grid h-52 place-items-center text-[13.5px] text-muted-foreground">Nothing in the last {days} days.</p>
        ) : (
          <Columns
            key={tab}
            name={t.name}
            whole={tab !== "monthly"}
            format={(v) => show(tab, v)}
            rows={buckets.map((b) => ({ key: b.key, label: bucketLabel({ from: b.key, to: b.to }, days), short: bucketLabel({ from: b.key, to: b.to }, days, true), value: b[tab], extra: tab === "calls" && b.calls ? `${b.reached} reached` : undefined }))}
          />
        )}
        <p className="mt-4 text-[13px] text-muted-foreground">
          {note ? `${note} ` : ""}Changes are against the {days} days before.
        </p>
      </CardBody>
    </Card>
  );
}
