"use client";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox, Switch } from "@/components/ui/switch";
import {
  CustomerPicker,
  type CustomerOption,
} from "@/components/crm/customer-picker";
import {
  LineItemsEditor,
  toPayloadDiscount,
  toPayloadItems,
  type EditorDiscount,
  type EditorItem,
  type EditorService,
} from "@/components/crm/line-items-editor";
import { customerAddressesAction } from "@/app/(app)/crm-actions";
import { localInputToIso } from "@/lib/tz-input";
import { createJobAction } from "./actions";
import { ScheduleFields, type Crew, type Member } from "./schedule-fields";

export function NewJobEditor({
  initialCustomer,
  services,
  defaultTaxBps,
  members,
  crews,
  indicators,
  tz,
  interval,
  canSchedule,
  initialStart,
  expenseCategories,
}: {
  initialCustomer: CustomerOption | null;
  services: EditorService[];
  defaultTaxBps: number | null;
  members: Member[];
  crews: Crew[];
  indicators: { id: string; name: string; color: string }[];
  tz: string;
  interval: number;
  canSchedule: boolean;
  initialStart: string;
  /** Present when the user can add expenses: lets them log job costs (materials, dump fees) while creating the job. */
  expenseCategories?: { id: string; name: string }[];
}) {
  const [costs, setCosts] = useState<
    { vendor: string; categoryId: string; amount: string }[]
  >([]);
  const [customer, setCustomer] = useState(initialCustomer);
  const [addresses, setAddresses] = useState<
    { id: string; label: string; isPrimary: boolean }[]
  >([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [items, setItems] = useState<EditorItem[]>([]);
  const [discount, setDiscount] = useState<EditorDiscount>({
    type: "none",
    value: "",
  });
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [internal, setInternal] = useState("");
  const [ind, setInd] = useState<string[]>([]);
  const [schedule, setSchedule] = useState(!!initialStart);
  const [sched, setSched] = useState({
    local: initialStart,
    duration: 120,
    assigneeIds: [] as string[],
    crewId: null as string | null,
  });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>(
    {},
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [canOverride, setCanOverride] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!customer) return;
    let alive = true;
    customerAddressesAction(customer.id).then((a) => {
      if (!alive) return;
      setAddresses(a);
      setAddressId(a.find((x) => x.isPrimary)?.id ?? a[0]?.id ?? null);
    });
    return () => {
      alive = false;
    };
  }, [customer]);

  const [durationTouched, setDurationTouched] = useState(false);
  const onItems = (next: EditorItem[]) => {
    setItems(next);
    const mins = next.reduce((s, i) => s + (i.durationMinutes ?? 0), 0);
    // keep the suggested length in sync with the services until the user changes it
    if (mins > 0 && !durationTouched)
      setSched((s) => ({ ...s, duration: Math.ceil(mins / 30) * 30 }));
  };

  const submit = (override: boolean) =>
    start(async () => {
      if (!customer) {
        setErrors({ customerId: ["Choose a customer"] });
        return;
      }
      const startsAt =
        schedule && sched.local ? localInputToIso(sched.local, tz) : null;
      const r = await createJobAction({
        customerId: customer.id,
        addressId,
        title,
        items: toPayloadItems(items),
        discount: toPayloadDiscount(discount),
        instructions,
        internalNotes: internal,
        salespersonId: null,
        indicators: ind,
        startsAt,
        durationMinutes: schedule ? sched.duration : null,
        assigneeIds: schedule ? sched.assigneeIds : [],
        crewId: schedule ? sched.crewId : null,
        override,
        expenses: costs.filter((c) => c.vendor.trim() && Number(c.amount) > 0),
      });
      if (r && r.ok === false) {
        setErrors(r.fieldErrors ?? {});
        setFormError(r.message ?? "Couldn't save");
        setCanOverride(/book anyway|minimum job price/i.test(r.message ?? ""));
        toast.error(r.message ?? "Couldn't save");
      }
    });

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
      <div className="space-y-5">
        {formError && (
          <Alert tone="danger">
            {formError}
            {canOverride && (
              <div className="mt-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => submit(true)}
                >
                  Book anyway
                </Button>
              </div>
            )}
          </Alert>
        )}
        <Card>
          <CardHeader title="Customer" />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer" error={errors.customerId} required>
              <CustomerPicker
                value={customer}
                onChange={setCustomer}
                invalid={!!errors.customerId}
              />
            </Field>
            <Field label="Service address">
              <Select
                value={addressId ?? ""}
                onChange={(e) => setAddressId(e.target.value || null)}
                disabled={!customer}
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
            <Field
              label="Job title"
              className="sm:col-span-2"
              hint="Defaults to the service names."
            >
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Services" />
          <CardBody>
            <LineItemsEditor
              items={items}
              onChange={onItems}
              services={services}
              discount={discount}
              onDiscountChange={setDiscount}
              defaultTaxBps={defaultTaxBps}
              allowOptional={false}
              errors={errors}
            />
          </CardBody>
        </Card>
        {expenseCategories && expenseCategories.length > 0 && (
          <Card>
            <CardHeader
              title="Job costs"
              description="Materials, dump fees, rentals: anything you spend on this job. It comes off the job's profit and goes into Expenses."
            />
            <CardBody className="space-y-2">
              {costs.map((c, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_180px_120px_auto]"
                >
                  <Input
                    aria-label={`Cost ${i + 1}: paid to`}
                    placeholder="Paid to (e.g. Home Depot)"
                    value={c.vendor}
                    onChange={(e) =>
                      setCosts((s) =>
                        s.map((x, j) =>
                          j === i ? { ...x, vendor: e.target.value } : x,
                        ),
                      )
                    }
                    className="col-span-2 sm:col-span-1"
                  />
                  <Select
                    aria-label={`Cost ${i + 1}: category`}
                    value={c.categoryId}
                    onChange={(e) =>
                      setCosts((s) =>
                        s.map((x, j) =>
                          j === i ? { ...x, categoryId: e.target.value } : x,
                        ),
                      )
                    }
                  >
                    {expenseCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </Select>
                  <Input
                    aria-label={`Cost ${i + 1}: amount`}
                    inputMode="decimal"
                    placeholder="$0.00"
                    value={c.amount}
                    onChange={(e) =>
                      setCosts((s) =>
                        s.map((x, j) =>
                          j === i ? { ...x, amount: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove cost ${i + 1}`}
                    onClick={() => setCosts((s) => s.filter((_, j) => j !== i))}
                  >
                    <X />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setCosts((s) => [
                    ...s,
                    {
                      vendor: "",
                      categoryId: expenseCategories[0].id,
                      amount: "",
                    },
                  ])
                }
              >
                <Plus /> Add a cost
              </Button>
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title="Notes" />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Instructions for the crew"
              hint="Shown on the job sheet and the crew's phone."
            >
              <Textarea
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                rows={3}
              />
            </Field>
            <Field label="Internal notes" hint="Office only.">
              <Textarea
                value={internal}
                onChange={(e) => setInternal(e.target.value)}
                rows={3}
              />
            </Field>
            {indicators.length > 0 && (
              <div className="flex flex-wrap gap-3 sm:col-span-2">
                {indicators.map((i) => (
                  <label
                    key={i.id}
                    className="flex items-center gap-1.5 text-[13px]"
                  >
                    <Checkbox
                      checked={ind.includes(i.id)}
                      onCheckedChange={(v) =>
                        setInd((s) =>
                          v ? [...s, i.id] : s.filter((x) => x !== i.id),
                        )
                      }
                    />
                    <span
                      className="size-2 rounded-full"
                      style={{ background: i.color }}
                    />{" "}
                    {i.name}
                  </label>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
      <Card className="h-fit xl:sticky xl:top-20">
        <CardHeader
          title="Schedule"
          actions={
            canSchedule && (
              <Switch
                checked={schedule}
                onCheckedChange={setSchedule}
                aria-label="Schedule now"
              />
            )
          }
        />
        <CardBody className="space-y-4">
          {!canSchedule && (
            <p className="text-[13px] text-muted-foreground">
              The office will schedule this job.
            </p>
          )}
          {canSchedule && !schedule && (
            <p className="text-[13px] text-muted-foreground">
              The job will be saved as unscheduled and appear in the
              calendar&apos;s unscheduled list.
            </p>
          )}
          {canSchedule && schedule && (
            <ScheduleFields
              value={sched}
              onChange={(v) => {
                if (v.duration !== sched.duration) setDurationTouched(true);
                setSched(v);
              }}
              members={members}
              crews={crews}
              interval={interval}
            />
          )}
          <Button
            className="w-full"
            size="lg"
            loading={pending}
            onClick={() => submit(false)}
          >
            Create job
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}
