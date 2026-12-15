"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { INDUSTRIES, type ServiceTrade } from "@/lib/industries";
import { audienceWords, type Audience, type PlanFilter } from "@/lib/automation-audience";
import { setAudienceAction } from "../actions";

const PLANS: { key: PlanFilter; label: string; hint: string }[] = [
  { key: "any", label: "Plan or not", hint: "Everyone" },
  { key: "plan", label: "Service plan only", hint: "Customers on a service plan" },
  { key: "one_time", label: "No service plan", hint: "One-off jobs only" },
];

/** Who gets this automation: certain trades only, and within that, service-plan customers or not. Saves as you tap. */
export function AudienceCard({ id, initial, trades, canManage }: { id: string; initial: Audience; trades: ServiceTrade[]; canManage: boolean }) {
  const [aud, setAud] = useState<Audience>(initial);
  const [pending, start] = useTransition();
  const save = (next: Audience) => {
    const before = aud;
    setAud(next);
    start(async () => {
      const r = await setAudienceAction(id, next.trades, next.plan);
      if (!r.ok) {
        setAud(before);
        toast.error(r.message ?? "Couldn't save");
      }
    });
  };
  const toggle = (t: ServiceTrade) => save({ ...aud, trades: aud.trades.includes(t) ? aud.trades.filter((x) => x !== t) : [...aud.trades, t] });
  const pill = "rounded-full border border-border px-3 py-1.5 text-[13px] text-muted-foreground aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary disabled:opacity-60";
  return (
    <section aria-label="Who gets this" className="mx-auto mb-4 w-full max-w-5xl rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold">Who gets this</h2>
        <p className="text-[12.5px] text-muted-foreground">{audienceWords(aud)}</p>
      </div>
      {trades.length > 1 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[12.5px] text-muted-foreground">Trades. Pick none to include them all.</p>
          <div className="flex flex-wrap gap-1.5">
            {trades.map((t) => (
              <button key={t} type="button" aria-pressed={aud.trades.includes(t)} disabled={!canManage || pending} onClick={() => toggle(t)} className={pill}>
                {INDUSTRIES.find((i) => i.key === t)?.label ?? t}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-3">
        <p className="mb-1.5 text-[12.5px] text-muted-foreground">{aud.trades.length ? "Within those trades" : "Service plans"}</p>
        <div role="group" aria-label="Service plan" className="flex flex-wrap gap-1.5">
          {PLANS.map((p) => (
            <button key={p.key} type="button" title={p.hint} aria-pressed={aud.plan === p.key} disabled={!canManage || pending} onClick={() => save({ ...aud, plan: p.key })} className={pill}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
