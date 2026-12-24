"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { STAGE_INFO, type Stage } from "@/lib/outbound";
import { formatPhone } from "@/lib/phone";
import { mergeAction } from "../../crm-actions";
import { useRun } from "../../use-run";

type P = { id: string; company: string; contactName: string | null; phone: string | null; email: string | null; city: string | null; attempts: number; stage: string };

export function DuplicateGroup({ why, prospects }: { why: string; prospects: P[] }) {
  const { pending, run } = useRun();
  const [keep, setKeep] = useState([...prospects].sort((a, b) => b.attempts - a.attempts)[0].id);
  const rest = prospects.filter((p) => p.id !== keep);
  const mergeAll = async () => {
    let last = await mergeAction(keep, rest[0].id);
    for (const p of rest.slice(1)) if (last.ok) last = await mergeAction(keep, p.id);
    return last;
  };
  return (
    <Card>
      <CardHeader title={why} />
      <fieldset>
        <legend className="sr-only">Which one to keep</legend>
        {prospects.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-start gap-3 border-b border-border px-5 py-3 last:border-0 hover:bg-surface-2/50">
            <input type="radio" name={prospects[0].id} checked={keep === p.id} onChange={() => setKeep(p.id)} className="mt-1 accent-[var(--primary)]" />
            <span className="min-w-0 flex-1 text-[13.5px]">
              <Link href={`/outbound/prospects/${p.id}`} className="font-medium hover:underline">
                {p.company}
              </Link>
              <span className="block truncate text-[12.5px] text-muted-foreground">{[p.contactName, p.phone ? formatPhone(p.phone) : null, p.email, p.city].filter(Boolean).join(", ")}</span>
            </span>
            <span className="shrink-0 text-[12.5px] text-muted-foreground">
              {STAGE_INFO[p.stage as Stage]?.label}, {p.attempts} {p.attempts === 1 ? "try" : "tries"}
            </span>
          </label>
        ))}
      </fieldset>
      <CardFooter>
        <Button size="sm" loading={pending} onClick={() => run(mergeAll)}>
          Keep this one, merge {rest.length === 1 ? "the other" : `the other ${rest.length}`}
        </Button>
      </CardFooter>
    </Card>
  );
}
