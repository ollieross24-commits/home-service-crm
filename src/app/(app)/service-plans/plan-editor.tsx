"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { LineItemsEditor, toPayloadItems, type EditorItem, type EditorService } from "@/components/crm/line-items-editor";
import { customerAddressesAction } from "@/app/(app)/crm-actions";
import { computeTotals, formatMoney, parseMoneyToCents } from "@/lib/money";
import { FREQUENCY_LABEL, termEnd, visitDates, visitsPerYear, type Frequency, type Unit } from "@/lib/plan-schedule";
import { savePlanAction } from "./actions";

export type PlanEditorInitial = {
  id?: string;
  customer: CustomerOption | null;
  addressId: string | null;
  name: string;
  frequency: Frequency;
  customEvery: number | null;
  customUnit: Unit | null;
  startDate: string;
  termMonths: number;
  items: EditorItem[];
  discountPercent: string;
  billing: "per_visit" | "upfront";
  autoRenew: boolean;
  renewalNoticeDays: number;
  notes: string;
};

export function PlanEditor({ initial, services, defaultTaxBps }: { initial: PlanEditorInitial; services: EditorService[]; defaultTaxBps: number | null }) {
  const [v, setV] = useState(initial);
  const [addresses, setAddresses] = useState<{ id: string; label: string; isPrimary: boolean }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof PlanEditorInitial>(k: K, val: PlanEditorInitial[K]) => setV((s) => ({ ...s, [k]: val }));

  useEffect(() => {
    if (!v.customer) return;
    let alive = true;
    customerAddressesAction(v.customer.id).then((a) => {
      if (!alive) return;
      setAddresses(a);
      setV((s) => ({ ...s, addressId: s.addressId && a.some((x) => x.id === s.addressId) ? s.addressId : (a.find((x) => x.isPrimary)?.id ?? a[0]?.id ?? null) }));
    });
    return () => {
      alive = false;
    };
  }, [v.customer]);

  const preview = useMemo(() => {
    try {
      const end = termEnd(v.startDate, v.termMonths);
      const dates = visitDates(v.startDate, end, v.frequency, v.customEvery, v.customUnit);
      const pct = Number(v.discountPercent) || 0;
      const t = computeTotals(
        v.items.map((i) => ({ quantity: Number(i.quantity) || 0, unitPriceCents: parseMoneyToCents(i.price) ?? 0, taxRateBps: i.taxRateBps, included: true })),
        pct > 0 ? { type: "percent", bps: Math.round(pct * 100) } : null,
      );
      const perVisit = t.subtotalCents - t.discountCents;
      return { dates, perVisit, tax: t.taxCents, contract: perVisit * dates.length, annual: perVisit * visitsPerYear(v.frequency, v.customEvery, v.customUnit), end, error: null as string | null };
    } catch (e) {
      return { dates: [] as string[], perVisit: 0, tax: 0, contract: 0, annual: 0, end: "", error: e instanceof Error ? e.message : "Invalid schedule" };
    }
  }, [v]);

  const save = () =>
    start(async () => {
      if (!v.customer) return setErrors({ customerId: ["Choose a customer"] });
      const r = await savePlanAction({
        id: v.id,
        customerId: v.customer.id,
        addressId: v.addressId,
        name: v.name,
        frequency: v.frequency,
        customEvery: v.frequency === "custom" ? v.customEvery : null,
        customUnit: v.frequency === "custom" ? v.customUnit : null,
        startDate: v.startDate,
        termMonths: v.termMonths,
        items: toPayloadItems(v.items).map((i) => ({ ...i, optional: false, selected: true })),
        discountPercent: Number(v.discountPercent) || 0,
        billing: v.billing,
        autoRenew: v.autoRenew,
        renewalNoticeDays: v.renewalNoticeDays,
        notes: v.notes,
      });
      if (r && !r.ok) {
        setErr(r.message ?? "Couldn't save");
        setErrors(r.fieldErrors ?? {});
        toast.error(r.message ?? "Couldn't save");
      }
    });

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        {err && <Alert tone="danger">{err}</Alert>}
        <Card>
          <CardHeader title="Customer & plan" />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer" error={errors.customerId} required>
              <CustomerPicker value={v.customer} onChange={(c) => set("customer", c)} />
            </Field>
            <Field label="Service address">
              <Select value={v.addressId ?? ""} onChange={(e) => set("addressId", e.target.value || null)} disabled={!v.customer}>
                {addresses.length === 0 && <option value="">No address on file</option>}
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Plan name" error={errors.name} className="sm:col-span-2" required>
              <Input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Spring & fall window maintenance" />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Schedule" />
          <CardBody className="grid gap-3 sm:grid-cols-3">
            <Field label="How often">
              <Select value={v.frequency} onChange={(e) => set("frequency", e.target.value as Frequency)}>
                {Object.entries(FREQUENCY_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            {v.frequency === "custom" && (
              <div className="grid grid-cols-2 gap-2">
                <Field label="Every" error={errors.customEvery}>
                  <Input type="number" min={1} value={v.customEvery ?? ""} onChange={(e) => set("customEvery", e.target.value ? Number(e.target.value) : null)} />
                </Field>
                <Field label="Unit">
                  <Select value={v.customUnit ?? "weeks"} onChange={(e) => set("customUnit", e.target.value as Unit)}>
                    <option value="days">days</option>
                    <option value="weeks">weeks</option>
                    <option value="months">months</option>
                  </Select>
                </Field>
              </div>
            )}
            <Field label="First visit">
              <Input type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} />
            </Field>
            <Field label="Term">
              <Select value={String(v.termMonths)} onChange={(e) => set("termMonths", Number(e.target.value))}>
                {[3, 6, 12, 18, 24, 36].map((m) => (
                  <option key={m} value={m}>
                    {m} months
                  </option>
                ))}
              </Select>
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Services each visit" />
          <CardBody className="space-y-3">
            <LineItemsEditor items={v.items} onChange={(items) => set("items", items)} services={services} discount={{ type: "none", value: "" }} onDiscountChange={() => {}} defaultTaxBps={defaultTaxBps} allowOptional={false} errors={errors} />
            <Field label="Plan discount (%)" hint="Applied to every visit, e.g. a member discount." className="max-w-48">
              <Input inputMode="decimal" value={v.discountPercent} onChange={(e) => set("discountPercent", e.target.value)} />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Billing & renewal" />
          <CardBody className="space-y-4">
            <Field label="Billing">
              <Select value={v.billing} onChange={(e) => set("billing", e.target.value as "per_visit")}>
                <option value="per_visit">Invoice after each visit</option>
                <option value="upfront">One invoice up front for the whole term</option>
              </Select>
            </Field>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              <span>
                <span className="font-medium">Renew automatically</span>
                <span className="block text-[12.5px] text-muted-foreground">Starts a new term at the same price when this one ends.</span>
              </span>
              <Switch checked={v.autoRenew} onCheckedChange={(x) => set("autoRenew", x)} aria-label="Auto renew" />
            </label>
            <Field label="Remind me this many days before it ends" className="max-w-xs">
              <Input type="number" min={0} value={v.renewalNoticeDays} onChange={(e) => set("renewalNoticeDays", Number(e.target.value))} />
            </Field>
            <Field label="Notes for the crew">
              <Textarea value={v.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
            </Field>
          </CardBody>
        </Card>
      </div>
      <Card className="h-fit xl:sticky xl:top-20">
        <CardHeader title="Summary" />
        <CardBody className="space-y-3 text-[13.5px]">
          {preview.error ? (
            <Alert tone="warning">{preview.error}</Alert>
          ) : (
            <>
              <Line l="Per visit (before tax)" v={formatMoney(preview.perVisit)} />
              <Line l="Tax per visit" v={formatMoney(preview.tax)} />
              <Line l="Visits this term" v={String(preview.dates.length)} />
              <Line l="Contract value" v={formatMoney(preview.contract)} strong />
              <Line l="Annual value (ARR)" v={formatMoney(Math.round(preview.annual))} />
              <div>
                <p className="mb-1 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Visit dates</p>
                <ol className="max-h-48 space-y-0.5 overflow-y-auto text-muted-foreground">
                  {preview.dates.map((d, i) => (
                    <li key={d} className="tabular">
                      {i + 1}. {new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
          <Button size="lg" className="w-full" loading={pending} onClick={save}>
            {v.id ? "Save plan" : "Create plan"}
          </Button>
          <p className="text-[12px] text-subtle-foreground">Nothing is sent yet. Next you can send the agreement to sign.</p>
        </CardBody>
      </Card>
    </div>
  );
}

function Line({ l, v, strong }: { l: string; v: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "border-t border-border pt-2 font-semibold" : ""}`}>
      <span className={strong ? "" : "text-muted-foreground"}>{l}</span>
      <span className="tabular">{v}</span>
    </div>
  );
}
