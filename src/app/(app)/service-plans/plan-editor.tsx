"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import {
  CustomerPicker,
  type CustomerOption,
} from "@/components/crm/customer-picker";
import {
  LineItemsEditor,
  toPayloadItems,
  type EditorItem,
  type EditorService,
} from "@/components/crm/line-items-editor";
import { customerAddressesAction } from "@/app/(app)/crm-actions";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { termPricing, type PlanDiscount } from "@/lib/plan-pricing";
import {
  FREQUENCY_LABEL,
  termEnd,
  visitDates,
  visitsPerYear,
  type Frequency,
  type Unit,
} from "@/lib/plan-schedule";
import { savePlanAction, saveTemplateAction } from "./actions";
import { FileSignature, LayoutTemplate } from "lucide-react";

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
  /** "percent" takes discountPercent off every visit, "amount" takes discountAmount dollars off. */
  discountType?: "percent" | "amount";
  discountAmount?: string;
  /** Dollar price for single visits that differ from the standard one, keyed by visit number. */
  visitPrices?: Record<string, string>;
  billing: "per_visit" | "upfront";
  autoRenew: boolean;
  renewalNoticeDays: number;
  notes: string;
  /** Template mode only. */
  description?: string;
};

/** A template as the editor needs it to fill itself in. */
export type TemplateOption = Omit<
  PlanEditorInitial,
  "customer" | "addressId" | "startDate" | "id"
> & { id: string; annualLabel: string };

export function PlanEditor({
  initial,
  services,
  defaultTaxBps,
  mode = "plan",
  templates = [],
}: {
  initial: PlanEditorInitial;
  services: EditorService[];
  defaultTaxBps: number | null;
  mode?: "plan" | "template";
  templates?: TemplateOption[];
}) {
  const isTemplate = mode === "template";
  const [fromTemplate, setFromTemplate] = useState<string | null>(null);
  const applyTemplate = (t: TemplateOption) => {
    setFromTemplate(t.id);
    setV((s) => ({
      ...s,
      name: t.name,
      frequency: t.frequency,
      customEvery: t.customEvery,
      customUnit: t.customUnit,
      termMonths: t.termMonths,
      items: t.items.map((i, n) => ({
        ...i,
        key: `${t.id}-${n}-${Date.now()}`,
      })),
      discountPercent: t.discountPercent,
      billing: t.billing,
      autoRenew: t.autoRenew,
      renewalNoticeDays: t.renewalNoticeDays,
      notes: t.notes,
    }));
  };
  const [v, setV] = useState(initial);
  const [addresses, setAddresses] = useState<
    { id: string; label: string; isPrimary: boolean }[]
  >([]);
  const [err, setErr] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>(
    {},
  );
  const [pending, start] = useTransition();
  const set = <K extends keyof PlanEditorInitial>(
    k: K,
    val: PlanEditorInitial[K],
  ) => setV((s) => ({ ...s, [k]: val }));

  useEffect(() => {
    if (!v.customer) return;
    let alive = true;
    customerAddressesAction(v.customer.id).then((a) => {
      if (!alive) return;
      setAddresses(a);
      setV((s) => ({
        ...s,
        addressId:
          s.addressId && a.some((x) => x.id === s.addressId)
            ? s.addressId
            : (a.find((x) => x.isPrimary)?.id ?? a[0]?.id ?? null),
      }));
    });
    return () => {
      alive = false;
    };
  }, [v.customer]);

  const preview = useMemo(() => {
    try {
      const end = termEnd(v.startDate, v.termMonths);
      const dates = visitDates(
        v.startDate,
        end,
        v.frequency,
        v.customEvery,
        v.customUnit,
      );
      const lines = v.items.map((i) => ({
        quantity: Number(i.quantity) || 0,
        unitPriceCents: parseMoneyToCents(i.price) ?? 0,
        taxRateBps: i.taxRateBps,
      }));
      const prices: Record<string, number> = {};
      for (const [k, val] of Object.entries(v.visitPrices ?? {})) {
        const c = val.trim() === "" ? null : parseMoneyToCents(val);
        if (c != null) prices[k] = c;
      }
      const t = termPricing(lines, discountOf(v), prices, dates.length);
      const perVisit = t.standard.priceCents;
      const perYear = visitsPerYear(v.frequency, v.customEvery, v.customUnit);
      return {
        dates,
        perVisit,
        list: t.standard.listCents,
        each: t.each.map((e) => e.priceCents),
        tax: t.standard.taxCents,
        contract: t.contractCents,
        // a year of visits at the average price, so a cheaper first clean pulls the figure down
        annual: dates.length ? (t.contractCents / dates.length) * perYear : 0,
        end,
        error: null as string | null,
      };
    } catch (e) {
      return {
        dates: [] as string[],
        perVisit: 0,
        list: 0,
        each: [] as number[],
        tax: 0,
        contract: 0,
        annual: 0,
        end: "",
        error: e instanceof Error ? e.message : "Invalid schedule",
      };
    }
  }, [v]);

  const save = (send = false) =>
    start(async () => {
      if (isTemplate) {
        const r = await saveTemplateAction({
          id: v.id,
          name: v.name,
          description: v.description ?? "",
          frequency: v.frequency,
          customEvery: v.frequency === "custom" ? v.customEvery : null,
          customUnit: v.frequency === "custom" ? v.customUnit : null,
          termMonths: v.termMonths,
          items: toPayloadItems(v.items).map((i) => ({
            ...i,
            optional: false,
            selected: true,
          })),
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
        return;
      }
      if (!v.customer) return setErrors({ customerId: ["Choose a customer"] });
      const r = await savePlanAction({
        send,
        id: v.id,
        customerId: v.customer.id,
        addressId: v.addressId,
        name: v.name,
        frequency: v.frequency,
        customEvery: v.frequency === "custom" ? v.customEvery : null,
        customUnit: v.frequency === "custom" ? v.customUnit : null,
        startDate: v.startDate,
        termMonths: v.termMonths,
        items: toPayloadItems(v.items).map((i) => ({
          ...i,
          optional: false,
          selected: true,
        })),
        discountPercent: v.discountType === "amount" ? 0 : Number(v.discountPercent) || 0,
        discountType: v.discountType ?? "percent",
        discountAmountCents: v.discountType === "amount" ? (parseMoneyToCents(v.discountAmount ?? "") ?? 0) : 0,
        visitPrices: Object.fromEntries(
          Object.entries(v.visitPrices ?? {}).flatMap(([k, val]) => {
            const c = val.trim() === "" ? null : parseMoneyToCents(val);
            return c == null ? [] : [[k, c]];
          }),
        ),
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
        {!isTemplate && !v.id && templates.length > 0 && (
          <Card>
            <CardHeader
              title="Start from a template"
              description="Fills in the services, price, schedule and term. Pick the customer and first visit, and you're done."
            />
            <CardBody className="flex flex-wrap gap-2">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => applyTemplate(t)}
                  aria-pressed={fromTemplate === t.id}
                  className="flex min-w-44 items-start gap-2.5 rounded-lg border border-border px-3 py-2 text-left hover:border-primary/50 hover:bg-surface-2 aria-pressed:border-primary aria-pressed:bg-primary-soft"
                >
                  <LayoutTemplate
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    aria-hidden
                  />
                  <span>
                    <span className="block text-[13.5px] font-medium">
                      {t.name}
                    </span>
                    <span className="block text-[12px] text-muted-foreground">
                      {FREQUENCY_LABEL[t.frequency]} · {t.annualLabel}/yr
                    </span>
                  </span>
                </button>
              ))}
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title={isTemplate ? "Template" : "Customer & plan"} />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {isTemplate ? (
              <Field
                label="What it includes"
                className="sm:col-span-2"
                hint="Shown when you pick a template, e.g. 'Exterior windows, spring and fall'."
              >
                <Input
                  value={v.description ?? ""}
                  onChange={(e) => set("description", e.target.value)}
                />
              </Field>
            ) : (
              <>
                <Field label="Customer" error={errors.customerId} required>
                  <CustomerPicker
                    value={v.customer}
                    onChange={(c) => set("customer", c)}
                  />
                </Field>
                <Field label="Service address">
                  <Select
                    value={v.addressId ?? ""}
                    onChange={(e) => set("addressId", e.target.value || null)}
                    disabled={!v.customer}
                  >
                    {addresses.length === 0 && (
                      <option value="">No address on file</option>
                    )}
                    {addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            <Field
              label={isTemplate ? "Template name" : "Plan name"}
              error={errors.name}
              className="sm:col-span-2"
              required
            >
              <Input
                value={v.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder={
                  isTemplate
                    ? "e.g. Biannual windows"
                    : "e.g. Spring & fall window maintenance"
                }
              />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Schedule" />
          <CardBody className="grid gap-3 sm:grid-cols-3">
            <Field label="How often">
              <Select
                value={v.frequency}
                onChange={(e) => set("frequency", e.target.value as Frequency)}
              >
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
                  <Input
                    type="number"
                    min={1}
                    value={v.customEvery ?? ""}
                    onChange={(e) =>
                      set(
                        "customEvery",
                        e.target.value && Number.isFinite(Number(e.target.value))
                          ? Number(e.target.value)
                          : null,
                      )
                    }
                  />
                </Field>
                <Field label="Unit">
                  <Select
                    value={v.customUnit ?? "weeks"}
                    onChange={(e) => set("customUnit", e.target.value as Unit)}
                  >
                    <option value="days">days</option>
                    <option value="weeks">weeks</option>
                    <option value="months">months</option>
                  </Select>
                </Field>
              </div>
            )}
            {!isTemplate && (
              <Field label="First visit">
                <Input
                  type="date"
                  value={v.startDate}
                  onChange={(e) => set("startDate", e.target.value)}
                />
              </Field>
            )}
            <Field label="Term">
              <Select
                value={String(v.termMonths)}
                onChange={(e) => set("termMonths", Number(e.target.value))}
              >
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
            <LineItemsEditor
              items={v.items}
              onChange={(items) => set("items", items)}
              services={services}
              discount={{ type: "none", value: "" }}
              onDiscountChange={() => {}}
              defaultTaxBps={defaultTaxBps}
              allowOptional={false}
              showDiscount={false}
              errors={errors}
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Plan discount" hint="Taken off every visit, e.g. a member discount." className="w-40">
                  <Input
                    inputMode="decimal"
                    placeholder={v.discountType === "amount" ? "$0.00" : "0"}
                    value={v.discountType === "amount" ? (v.discountAmount ?? "") : v.discountPercent}
                    onChange={(e) => set(v.discountType === "amount" ? "discountAmount" : "discountPercent", e.target.value)}
                  />
                </Field>
                {!isTemplate && (
                  <div role="group" aria-label="Discount type" className="mb-5 inline-flex rounded-lg border border-border p-0.5 text-[13px]">
                    {(["percent", "amount"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={(v.discountType ?? "percent") === t}
                        onClick={() => set("discountType", t)}
                        className="rounded-md px-3 py-1.5 font-medium text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                      >
                        {t === "percent" ? "%" : "$ per visit"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Billing & renewal" />
          <CardBody className="space-y-4">
            <Field label="Billing">
              <Select
                value={v.billing}
                onChange={(e) => set("billing", e.target.value as "per_visit")}
              >
                <option value="per_visit">Invoice after each visit</option>
                <option value="upfront">
                  One invoice up front for the whole term
                </option>
              </Select>
            </Field>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              <span>
                <span className="font-medium">Renew automatically</span>
                <span className="block text-[12.5px] text-muted-foreground">
                  Starts a new term at the same price when this one ends.
                </span>
              </span>
              <Switch
                checked={v.autoRenew}
                onCheckedChange={(x) => set("autoRenew", x)}
                aria-label="Auto renew"
              />
            </label>
            <Field
              label="Remind me this many days before it ends"
              className="max-w-xs"
            >
              <Input
                type="number"
                min={0}
                value={v.renewalNoticeDays}
                onChange={(e) =>
                  set("renewalNoticeDays", Number(e.target.value) || 0)
                }
              />
            </Field>
            <Field label="Notes for the crew">
              <Textarea
                value={v.notes}
                onChange={(e) => set("notes", e.target.value)}
                rows={2}
              />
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
              <Line
                l="Per visit (before tax)"
                v={formatMoney(preview.perVisit)}
              />
              <Line l="Tax per visit" v={formatMoney(preview.tax)} />
              <Line l="Visits this term" v={String(preview.dates.length)} />
              <Line
                l="Contract value"
                v={formatMoney(preview.contract)}
                strong
              />
              <Line
                l="Annual value (ARR)"
                v={formatMoney(Math.round(preview.annual))}
              />
              <div>
                <p className="mb-1 text-[12px] font-medium text-muted-foreground">
                  {isTemplate ? "Visit dates" : "Visits and their price"}
                </p>
                {!isTemplate && (
                  <p className="mb-2 text-[12px] text-subtle-foreground">
                    Change a visit's price for a cheaper first clean, or a pricier one. Blank uses {formatMoney(preview.perVisit)}.
                  </p>
                )}
                <ol className="max-h-72 space-y-1 overflow-y-auto">
                  {preview.dates.map((d, i) => {
                    const custom = (v.visitPrices?.[String(i + 1)] ?? "").trim() !== "";
                    return (
                      <li key={d} className="flex items-center justify-between gap-2">
                        <span className="tabular text-muted-foreground">
                          {i + 1}.{" "}
                          {new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
                        </span>
                        {isTemplate ? null : (
                          <span className="flex items-center gap-1.5">
                            {preview.list > (preview.each[i] ?? 0) && (
                              <span className="tabular text-[11.5px] text-subtle-foreground line-through">{formatMoney(preview.list)}</span>
                            )}
                            <Input
                              aria-label={`Price of visit ${i + 1}`}
                              inputMode="decimal"
                              className={`h-8 w-24 text-right tabular ${custom ? "border-primary" : ""}`}
                              placeholder={formatMoney(preview.perVisit)}
                              value={v.visitPrices?.[String(i + 1)] ?? ""}
                              onChange={(e) => set("visitPrices", { ...(v.visitPrices ?? {}), [String(i + 1)]: e.target.value })}
                            />
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </>
          )}
          {isTemplate ? (
            <>
              <Button
                size="lg"
                className="w-full"
                loading={pending}
                onClick={() => save()}
              >
                Save template
              </Button>
              <p className="text-[12px] text-subtle-foreground">
                Visit dates above are an example starting today.
              </p>
            </>
          ) : v.id ? (
            <Button
              size="lg"
              className="w-full"
              loading={pending}
              onClick={() => save()}
            >
              Save plan
            </Button>
          ) : (
            <>
              <Button
                size="lg"
                className="w-full"
                loading={pending}
                onClick={() => save(true)}
              >
                <FileSignature /> Create and send to sign
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                disabled={pending}
                onClick={() => save()}
              >
                Save as draft
              </Button>
              <p className="text-[12px] text-subtle-foreground">
                Once they sign, the visits go on the schedule and a signed PDF
                is saved to their files.
              </p>
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function discountOf(v: PlanEditorInitial): PlanDiscount {
  if (v.discountType === "amount") {
    const c = parseMoneyToCents(v.discountAmount ?? "") ?? 0;
    return c > 0 ? { type: "amount", cents: c } : { type: "none" };
  }
  const pct = Number(v.discountPercent) || 0;
  return pct > 0 ? { type: "percent", percent: pct } : { type: "none" };
}

function Line({ l, v, strong }: { l: string; v: string; strong?: boolean }) {
  return (
    <div
      className={`flex justify-between ${strong ? "border-t border-border pt-2 font-semibold" : ""}`}
    >
      <span className={strong ? "" : "text-muted-foreground"}>{l}</span>
      <span className="tabular">{v}</span>
    </div>
  );
}
