"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox, Switch } from "@/components/ui/switch";
import { DEFAULT_TERMS, commissionOn, termsText, type AffiliateTarget, type AffiliateTerms } from "@/lib/affiliates";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { useRun } from "@/lib/use-run";
import { CopyField } from "../../settings/quote-form/copy-field";
import { saveProgramAction } from "./actions";

export type Choice = AffiliateTarget & { name: string; slug: string };
export type TermsFields = { kind: "percent" | "fixed"; percent: string; amount: string; payments: string };
const KIND = { plan: "Sign-up page", page: "Landing page", booking: "Booking page" } as const;
const cad = (c: number) => formatMoney(c, "CAD", { showCents: c % 100 > 0 });
const dollars = (c: number) => (c % 100 ? (c / 100).toFixed(2) : String(c / 100));

export const fieldsOf = (t: AffiliateTerms): TermsFields => ({ kind: t.kind, percent: String(t.percent), amount: dollars(t.cents), payments: t.payments === null ? "" : String(t.payments) });
const asTerms = (f: TermsFields): AffiliateTerms | null => {
  const percent = Number(f.percent);
  const cents = parseMoneyToCents(f.amount);
  const payments = f.payments === "" ? null : Number(f.payments);
  if (f.kind === "percent" ? !(Number.isInteger(percent) && percent > 0 && percent <= 100) : !cents || cents < 100) return null;
  if (payments !== null && !(Number.isInteger(payments) && payments > 0)) return null;
  return { kind: f.kind, percent, cents: cents ?? 0, payments };
};

/** What someone earns, with the whole promise spelled out underneath in money. */
export function TermsEditor({ value, onChange, prefix }: { value: TermsFields; onChange: (v: TermsFields) => void; prefix: string }) {
  const set = (p: Partial<TermsFields>) => onChange({ ...value, ...p });
  const t = asTerms(value);
  const paid = 200_00;
  const each = t ? commissionOn(t, paid, 1) : 0;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="They earn" htmlFor={`${prefix}-kind`}>
          <Select id={`${prefix}-kind`} value={value.kind} onChange={(e) => set({ kind: e.target.value as TermsFields["kind"] })}>
            <option value="percent">A share of each payment</option>
            <option value="fixed">A set amount</option>
          </Select>
        </Field>
        {value.kind === "percent" ? (
          <Field label="Percent" htmlFor={`${prefix}-pct`}>
            <Input id={`${prefix}-pct`} inputMode="numeric" value={value.percent} onChange={(e) => set({ percent: e.target.value })} className="tabular-nums" />
          </Field>
        ) : (
          <Field label="Amount for each payment" htmlFor={`${prefix}-amt`}>
            <Input id={`${prefix}-amt`} inputMode="decimal" value={value.amount} onChange={(e) => set({ amount: e.target.value })} className="tabular-nums" />
          </Field>
        )}
        <Field label="Payments that count" htmlFor={`${prefix}-n`}>
          <Input id={`${prefix}-n`} inputMode="numeric" value={value.payments} onChange={(e) => set({ payments: e.target.value })} placeholder="All of them" className="tabular-nums" />
        </Field>
      </div>
      {t && (
        <p className="text-[13.5px]">
          {termsText(t)}.{" "}
          <span className="text-muted-foreground">
            A client paying {cad(paid)} a month earns them {t.payments === 1 ? `${cad(each)}, once` : t.payments === null ? `${cad(each)} a month` : `${cad(each)} a month, ${cad(each * t.payments)} in all`}.
          </span>
        </p>
      )}
    </div>
  );
}

type Program = { terms: AffiliateTerms; holdDays: number; cookieDays: number; targets: AffiliateTarget[]; open: boolean; intro: string | null; rules: string | null; joinUrl: string };

const RULES = "Say that you earn a commission whenever you recommend us.\nDon't bid on our name in ads, and don't send bulk emails or texts about us.\nDon't promise prices or results we don't advertise ourselves.\nSigning up yourself doesn't earn a commission.";

export function ProgramForm({ program, choices }: { program: Program | null; choices: Choice[] }) {
  const start = {
    terms: fieldsOf(program?.terms ?? DEFAULT_TERMS),
    holdDays: String(program?.holdDays ?? 30),
    cookieDays: String(program?.cookieDays ?? 60),
    targets: (program ? program.targets.filter((t) => choices.some((c) => c.id === t.id)) : choices.filter((c) => c.kind === "plan")).map(({ kind, id }) => ({ kind, id })),
    open: program?.open ?? false,
    intro: program?.intro ?? "",
    rules: program ? (program.rules ?? "") : RULES,
  };
  const [v, setV] = useState(start);
  const [saved, setSaved] = useState(program ? start : null);
  const { pending, run } = useRun();
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const changed = JSON.stringify(v) !== JSON.stringify(saved);
  const on = v.targets.flatMap((t) => choices.find((c) => c.id === t.id) ?? []);
  const off = choices.filter((c) => !v.targets.some((t) => t.id === c.id));
  const move = (i: number, by: number) => {
    const t = [...v.targets];
    [t[i], t[i + by]] = [t[i + by], t[i]];
    set({ targets: t });
  };
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="What they earn" description="Worked out from what a client really pays you, before tax. People keep the deal they had when they sent a client, even if you change it here." />
        <CardBody className="space-y-5">
          <TermsEditor prefix="pr" value={v.terms} onChange={(terms) => set({ terms })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Hold each commission, days" htmlFor="pr-hold" hint="Time for a refund to cancel it before you pay.">
              <Input id="pr-hold" inputMode="numeric" value={v.holdDays} onChange={(e) => set({ holdDays: e.target.value })} className="tabular-nums" />
            </Field>
            <Field label="Remember visitors, days" htmlFor="pr-cookie" hint="Someone who signs up within this time still counts.">
              <Input id="pr-cookie" inputMode="numeric" value={v.cookieDays} onChange={(e) => set({ cookieDays: e.target.value })} className="tabular-nums" />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Where links lead" description="The first page is what someone's main link opens. They also get a link to each of the others." />
        {choices.length === 0 ? (
          <CardBody>
            <Alert title="You need a live page first">
              Turn on sign-up for one of your <Link href="/outbound/clients?tab=plans" className="text-primary underline">plans</Link>, or put a <Link href="/outbound/pages" className="text-primary underline">landing page</Link> live.
            </Alert>
          </CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {[...on, ...off].map((c) => {
              const i = on.indexOf(c);
              return (
                <li key={c.id} className="flex min-h-12 items-center gap-3 px-5 py-2">
                  <Checkbox id={`t-${c.id}`} checked={i >= 0} onCheckedChange={(x) => set({ targets: x === true ? [...v.targets, { kind: c.kind, id: c.id }] : v.targets.filter((t) => t.id !== c.id) })} />
                  <label htmlFor={`t-${c.id}`} className="min-w-0 flex-1 text-[14px]">
                    <span className="block truncate">{c.name}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{i === 0 ? `${KIND[c.kind]}, opened by the main link` : KIND[c.kind]}</span>
                  </label>
                  {i >= 0 && on.length > 1 && (
                    <span className="flex gap-1">
                      <Button size="icon-sm" variant="ghost" disabled={i === 0} aria-label={`Move ${c.name} up`} onClick={() => move(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button size="icon-sm" variant="ghost" disabled={i === on.length - 1} aria-label={`Move ${c.name} down`} onClick={() => move(i, 1)}>
                        <ArrowDown />
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Let people ask to join"
          description="A public page with your deal and your rules. Nobody's link counts until you say yes."
          actions={<Switch checked={v.open} onCheckedChange={(open) => set({ open })} aria-label="Let people ask to join" />}
        />
        <CardBody className="space-y-4">
          {program && v.open && saved?.open && <CopyField label="Page to share" value={program.joinUrl} />}
          {v.open && (
            <Field label="Welcome, shown at the top" htmlFor="pr-intro">
              <Textarea id="pr-intro" rows={2} value={v.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={600} placeholder="Know a business that still runs on paper? Send them to us." />
            </Field>
          )}
          <Field label="Your rules" htmlFor="pr-rules" hint="Everyone sees these on their own page. In Canada, people who earn from a recommendation have to say so.">
            <Textarea id="pr-rules" rows={5} value={v.rules} onChange={(e) => set({ rules: e.target.value })} maxLength={5000} />
          </Field>
        </CardBody>
        <CardFooter>
          <Button loading={pending} disabled={!changed || !v.targets.length} onClick={() => run(() => saveProgramAction(v), () => setSaved(v))}>
            {program ? "Save program" : "Start the program"}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
