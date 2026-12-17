"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ticket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { issueAllCardsAction, saveCardSettingsAction } from "./actions";

/** Turn referral cards on, set what each card is worth and how many each house gets, and hand them out. */
export function CardSettingsForm({ cfg, currencySymbol, canSettings, canIssue, terms, privacy }: { cfg: { enabled: boolean; amountCents: number; perHouse: number; neededBeforeOwn: number; autoIssue: boolean; extraTerms: string }; currencySymbol: string; canSettings: boolean; canIssue: boolean; terms: { title: string; body: string[] }[]; privacy: { title: string; body: string[] }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [on, setOn] = useState(cfg.enabled);
  const [amount, setAmount] = useState(String(cfg.amountCents / 100));
  const [perHouse, setPerHouse] = useState(String(cfg.perHouse));
  const [needed, setNeeded] = useState(String(cfg.neededBeforeOwn));
  const [auto, setAuto] = useState(cfg.autoIssue);
  const [extra, setExtra] = useState(cfg.extraTerms);
  const save = (nextOn = on) =>
    start(async () => {
      const r = await saveCardSettingsAction({ enabled: nextOn, amount, perHouse, neededBeforeOwn: needed, autoIssue: auto, extraTerms: extra });
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save");
      router.refresh();
    });
  const issueAll = () =>
    start(async () => {
      const r = await issueAllCardsAction();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "Couldn't do that");
      router.refresh();
    });
  const per = Number(perHouse) || cfg.perHouse;
  const need = Number(needed) || cfg.neededBeforeOwn;
  return (
    <Card>
      <CardHeader title="Referral cards" description="Each customer gets a small set of numbered cards. New customers use one on their first visit. The customer can use their own after enough of the others were used by new customers." actions={<Ticket className="size-5 text-muted-foreground" aria-hidden />} />
      <CardBody className="space-y-4">
        <label className="flex items-center gap-2 text-[14px] font-medium">
          <Switch
            checked={on}
            disabled={!canSettings || pending}
            onCheckedChange={(v) => {
              setOn(v);
              save(v);
            }}
            aria-label="Give customers referral cards"
          />
          Give customers referral cards
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={`Each card is worth (${currencySymbol})`} htmlFor="rc-amount">
            <Input id="rc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!canSettings} />
          </Field>
          <Field label="Cards per customer" htmlFor="rc-per">
            <Input id="rc-per" inputMode="numeric" value={perHouse} onChange={(e) => setPerHouse(e.target.value)} disabled={!canSettings} />
          </Field>
          <Field label="Used by new customers first" htmlFor="rc-needed" hint="Before the customer can use their own.">
            <Input id="rc-needed" inputMode="numeric" value={needed} onChange={(e) => setNeeded(e.target.value)} disabled={!canSettings} />
          </Field>
        </div>
        <p className="text-[13px] text-muted-foreground">
          With these numbers: each customer gets {per} cards. Once {need} {need === 1 ? "is" : "are"} used by different new customers, they can use one of their own.
        </p>
        <label className="flex items-start gap-2 text-[13.5px]">
          <Switch checked={auto} disabled={!canSettings || pending} onCheckedChange={setAuto} aria-label="Hand out cards automatically" className="mt-0.5" />
          <span>
            Give a customer their cards by themselves once their first bill is paid
            <span className="block text-muted-foreground">Cards are only made. Nothing is texted or emailed to anyone.</span>
          </span>
        </label>
        <Field label="Extra terms (optional)" htmlFor="rc-extra" hint="Added to the end of the terms customers see, for example an expiry date or the area you serve. Up to 1,000 characters.">
          <textarea id="rc-extra" value={extra} onChange={(e) => setExtra(e.target.value)} disabled={!canSettings} maxLength={1000} rows={3} className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[14px] disabled:opacity-60" />
        </Field>
        <details className="rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-[13.5px]">
          <summary className="cursor-pointer font-medium">Terms and privacy customers will see</summary>
          <div className="mt-3 space-y-3 text-muted-foreground">
            {[...terms, ...privacy].map((s) => (
              <div key={s.title}>
                <p className="font-medium text-foreground">{s.title}</p>
                {s.body.map((p, i) => (
                  <p key={i} className="mt-1">
                    {p}
                  </p>
                ))}
              </div>
            ))}
            <p className="rounded-md bg-surface-2 p-2 text-[12.5px]">
              This is general starter wording written from your settings. It isn&apos;t legal advice, so have it checked for where you work. Customers reach it from the link on each card, and it is printed on the cards.
            </p>
          </div>
        </details>
        <div className="flex flex-wrap gap-2">
          {canSettings && (
            <Button onClick={() => save()} loading={pending} variant="secondary">
              Save
            </Button>
          )}
          {canIssue && on && (
            <Button onClick={issueAll} loading={pending} variant="secondary">
              Give cards to everyone who has paid
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
