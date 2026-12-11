"use client";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { ChevronDown, Plus, UserPlus, X } from "lucide-react";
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
import {
  addCustomerAddressAction,
  customerAddressesAction,
  quickCreateCustomerAction,
} from "@/app/(app)/crm-actions";
import {
  AddressField,
  emptyAddress,
  type AddressValue,
} from "@/components/crm/address-field";
import { localInputToIso } from "@/lib/tz-input";
import { parseMoneyToCents } from "@/lib/money";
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
  initialDuration,
  initialAssigneeIds,
  expenseCategories,
  initialCopy,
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
  /** A suggested slot's length in minutes (whole half hours), kept even when services are added. */
  initialDuration?: number;
  /** People to put on the job from the start, such as whoever's route a suggested slot joins. */
  initialAssigneeIds?: string[];
  /** Present when the user can add expenses: lets them log job costs (materials, dump fees) while creating the job. */
  expenseCategories?: { id: string; name: string }[];
  /** "Book again": a past job for this customer to start from. */
  initialCopy?: { title: string; instructions: string; addressId: string | null; items: EditorItem[] } | null;
}) {
  const [costs, setCosts] = useState<
    { vendor: string; categoryId: string; amount: string }[]
  >([]);
  const [customer, setCustomer] = useState(initialCustomer);
  // "New customer" mode: just a name, phone and address, created when the job is saved.
  const [newMode, setNewMode] = useState(false);
  const [newCust, setNewCust] = useState({ name: "", phone: "" });
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const [newAddr, setNewAddr] = useState<AddressValue>(emptyAddress());
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<
    { id: string; label: string; isPrimary: boolean }[]
  >([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [items, setItems] = useState<EditorItem[]>(initialCopy?.items ?? []);
  const [discount, setDiscount] = useState<EditorDiscount>({
    type: "none",
    value: "",
  });
  const [title, setTitle] = useState(initialCopy?.title ?? "");
  const [instructions, setInstructions] = useState(initialCopy?.instructions ?? "");
  const [internal, setInternal] = useState("");
  const [ind, setInd] = useState<string[]>([]);
  const [schedule, setSchedule] = useState(!!initialStart);
  const [sched, setSched] = useState({
    local: initialStart,
    duration: initialDuration ?? (Math.ceil((initialCopy?.items.reduce((m, i) => m + (i.durationMinutes ?? 0), 0) ?? 0) / 30) * 30 || 120),
    assigneeIds: initialAssigneeIds ?? [],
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
      setLoadedFor(customer.id);
      const copied = initialCopy?.addressId && customer.id === initialCustomer?.id ? a.find((x) => x.id === initialCopy.addressId) : undefined;
      setAddressId(copied?.id ?? a.find((x) => x.isPrimary)?.id ?? a[0]?.id ?? null);
    });
    return () => {
      alive = false;
    };
  }, [customer, initialCopy, initialCustomer]);

  const [durationTouched, setDurationTouched] = useState(initialDuration != null);
  const onItems = (next: EditorItem[]) => {
    setItems(next);
    const mins = next.reduce((s, i) => s + (i.durationMinutes ?? 0), 0);
    // keep the suggested length in sync with the services until the user changes it
    if (mins > 0 && !durationTouched)
      setSched((s) => ({ ...s, duration: Math.ceil(mins / 30) * 30 }));
  };

  const needsAddress =
    !!customer && loadedFor === customer.id && addresses.length === 0;

  const submit = (override: boolean) =>
    start(async () => {
      let cust = customer;
      let addrId = addressId;
      setDupWarning(null);
      if (newMode) {
        if (!newCust.name.trim()) {
          setErrors({ newName: ["Enter their name"] });
          return;
        }
        const c = await quickCreateCustomerAction({
          name: newCust.name,
          phone: newCust.phone,
          address: newAddr.line1.trim() ? newAddr : null,
          allowDuplicate: !!dupWarning,
        });
        if (!c.ok) {
          if (c.duplicate) setDupWarning(c.message);
          else toast.error(c.message);
          // Address problems come back as "address.line1"; show them on the address box.
          setErrors(
            Object.fromEntries(
              Object.entries(c.fieldErrors ?? {}).map(([k, v]) => [
                k.replace(/^address\./, ""),
                v,
              ]),
            ),
          );
          return;
        }
        // From here on it's an existing customer, so trying again never makes a second one.
        cust = c.customer;
        addrId = c.addressId;
        setCustomer(c.customer);
        setNewMode(false);
      } else if (!cust) {
        setErrors({ customerId: ["Choose a customer"] });
        return;
      } else if (needsAddress && newAddr.line1.trim()) {
        const a = await addCustomerAddressAction(cust.id, newAddr);
        if (!a.ok) {
          setErrors({ line1: [a.message] });
          return;
        }
        addrId = a.id;
        setAddressId(a.id);
        setAddresses([
          {
            id: a.id,
            label: [newAddr.line1, newAddr.city].filter(Boolean).join(", "),
            isPrimary: true,
          },
        ]);
      }
      const startsAt =
        schedule && sched.local ? localInputToIso(sched.local, tz) : null;
      const r = await createJobAction({
        customerId: cust!.id,
        addressId: addrId,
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
        expenses: costs.filter(
          (c) => c.vendor.trim() && (parseMoneyToCents(c.amount) ?? 0) > 0,
        ),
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
          <CardHeader
            title="Customer"
            actions={
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setNewMode((m) => !m);
                  setErrors({});
                  setDupWarning(null);
                }}
              >
                {newMode ? (
                  "Pick an existing customer"
                ) : (
                  <>
                    <UserPlus /> New customer
                  </>
                )}
              </Button>
            }
          />
          <CardBody className="space-y-3">
            {newMode ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Name"
                    htmlFor="nj-name"
                    error={errors.newName ?? errors.firstName}
                    required
                  >
                    <Input
                      id="nj-name"
                      autoFocus
                      value={newCust.name}
                      onChange={(e) =>
                        setNewCust((c) => ({ ...c, name: e.target.value }))
                      }
                      placeholder="First and last name"
                    />
                  </Field>
                  <Field label="Phone" htmlFor="nj-phone" error={errors.phone}>
                    <Input
                      id="nj-phone"
                      type="tel"
                      value={newCust.phone}
                      onChange={(e) =>
                        setNewCust((c) => ({ ...c, phone: e.target.value }))
                      }
                    />
                  </Field>
                </div>
                <AddressField
                  label="Address"
                  value={newAddr}
                  onChange={setNewAddr}
                  error={errors.line1}
                />
                {dupWarning && (
                  <Alert tone="warning">
                    {dupWarning} Pick them with &ldquo;Pick an existing
                    customer&rdquo;, or tap Create job again to add a new one
                    anyway.
                  </Alert>
                )}
              </>
            ) : (
              <>
                <Field label="Customer" error={errors.customerId} required>
                  <CustomerPicker
                    value={customer}
                    onChange={setCustomer}
                    invalid={!!errors.customerId}
                  />
                </Field>
                {needsAddress ? (
                  <AddressField
                    label="Service address"
                    value={newAddr}
                    onChange={setNewAddr}
                    error={errors.line1}
                  />
                ) : addresses.length > 1 ? (
                  <Field label="Service address">
                    <Select
                      value={addressId ?? ""}
                      onChange={(e) => setAddressId(e.target.value || null)}
                    >
                      {addresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
              </>
            )}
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
        <details className="group rounded-lg border border-border bg-surface shadow-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-[14px] font-semibold">
            Notes, title and costs
            <span className="font-normal text-muted-foreground">
              (optional)
            </span>
            <ChevronDown
              className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <div className="space-y-4 border-t border-border px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Job title"
                className="sm:col-span-2"
                hint="Leave blank to use the service names."
              >
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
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
            </div>
            {expenseCategories && expenseCategories.length > 0 && (
              <div className="space-y-2">
                <p className="text-[13px] font-medium">Job costs</p>
                <p className="text-[12.5px] text-muted-foreground">
                  Materials, dump fees, rentals. They come off the job&apos;s
                  profit and go into Expenses.
                </p>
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
                      onClick={() =>
                        setCosts((s) => s.filter((_, j) => j !== i))
                      }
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
              </div>
            )}
          </div>
        </details>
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
              weather={newMode || needsAddress ? { pin: newAddr } : { addressId }}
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
