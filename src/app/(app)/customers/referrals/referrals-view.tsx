"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Check, Gift } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { markRewardedAction, setReferralSettingsAction } from "./actions";

type Referrer = {
  id: string;
  name: string;
  waiting: { id: string; name: string; at: string }[];
  customers: { id: string; name: string; at: string; won: boolean; rewarded: boolean }[];
};
type Totals = { referrers: number; customers: number; won: number; owed: number; waiting: number };

export function ReferralsView({ enabled, reward, totals, referrers, canSettings, canMark }: { enabled: boolean; reward: string; totals: Totals; referrers: Referrer[]; canSettings: boolean; canMark: boolean }) {
  const [on, setOn] = useState(enabled);
  const [text, setText] = useState(reward);
  const [pending, start] = useTransition();
  const save = (nextOn = on) =>
    start(async () => {
      const r = await setReferralSettingsAction(nextOn, text);
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save");
    });
  const mark = (id: string, rewarded: boolean) =>
    start(async () => {
      const r = await markRewardedAction(id, rewarded);
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save");
    });
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Refer a neighbour" description="When on, each customer's private page gets a personal link to share. Whoever uses it lands on your quote form and shows up here, credited to them. Squall never texts or emails the customer who referred." actions={<Gift className="size-5 text-muted-foreground" aria-hidden />} />
        <CardBody className="space-y-3">
          <label className="flex items-center gap-2 text-[14px] font-medium">
            <Switch
              checked={on}
              disabled={!canSettings || pending}
              onCheckedChange={(v) => {
                setOn(v);
                save(v);
              }}
              aria-label="Let customers refer neighbours"
            />
            Let customers refer neighbours
          </label>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
            <Field label="Thank-you shown to customers" htmlFor="ref-reward" hint="For example: $25 off your next visit. Leave blank to show no reward.">
              <Input id="ref-reward" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} disabled={!canSettings} placeholder="$25 off your next visit" />
            </Field>
            {canSettings && (
              <Button onClick={() => save()} loading={pending} variant="secondary">
                Save
              </Button>
            )}
          </div>
        </CardBody>
      </Card>

      <section aria-label="Totals" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Referrers" value={totals.referrers} />
        <Stat label="People referred" value={totals.customers + totals.waiting} />
        <Stat label="Became paying" value={totals.won} />
        <Stat label="Thank-yous owed" value={totals.owed} tone={totals.owed > 0 ? "warn" : undefined} />
      </section>

      {referrers.length === 0 ? (
        <EmptyState icon={<Gift />} title="No referrals yet" description={on ? "When a customer shares their link and someone uses it, it shows up here." : "Turn it on above and customers will see their link on their private page."} />
      ) : (
        <ul className="space-y-3">
          {referrers.map((r) => {
            const owed = r.customers.filter((c) => c.won && !c.rewarded).length;
            return (
              <li key={r.id}>
                <Card>
                  <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
                    <Link href={`/customers/${r.id}`} className="text-[15px] font-semibold hover:underline">
                      {r.name}
                    </Link>
                    <span className="text-[13px] text-muted-foreground">
                      {r.customers.length + r.waiting.length} referred
                    </span>
                    {owed > 0 && <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[12px] font-medium text-[color:oklch(0.5_0.12_60)] dark:text-warning">{owed === 1 ? "1 thank-you owed" : `${owed} thank-yous owed`}</span>}
                  </div>
                  <ul className="divide-y divide-border">
                    {r.customers.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13.5px]">
                        <span className="min-w-0 flex-1">
                          <Link href={`/customers/${c.id}`} className="font-medium hover:underline">
                            {c.name}
                          </Link>
                          <span className="block text-[12.5px] text-muted-foreground">
                            {c.won ? "Customer, finished a job" : "Customer, no finished job yet"} · {formatDistanceToNow(new Date(c.at), { addSuffix: true })}
                          </span>
                        </span>
                        {c.rewarded ? (
                          <button type="button" disabled={!canMark || pending} onClick={() => mark(c.id, false)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] text-success hover:bg-surface-2">
                            <Check className="size-3.5" aria-hidden /> Thanked
                          </button>
                        ) : c.won && canMark ? (
                          <Button size="sm" onClick={() => mark(c.id, true)} loading={pending}>
                            Mark thanked
                          </Button>
                        ) : null}
                      </li>
                    ))}
                    {r.waiting.map((w) => (
                      <li key={w.id} className="px-4 py-2.5 text-[13.5px]">
                        <Link href={`/leads/${w.id}`} className="font-medium hover:underline">
                          {w.name}
                        </Link>
                        <span className="block text-[12.5px] text-muted-foreground">New lead, not a customer yet · {formatDistanceToNow(new Date(w.at), { addSuffix: true })}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div className={tone === "warn" ? "rounded-xl border border-warning/40 bg-warning-soft p-3.5" : "rounded-xl border border-border bg-surface p-3.5"}>
      <p className="text-[22px] font-semibold leading-tight tabular">{value}</p>
      <p className="text-[12.5px] text-muted-foreground">{label}</p>
    </div>
  );
}
