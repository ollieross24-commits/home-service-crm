"use client";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { LineItemsEditor, toPayloadDiscount, toPayloadItems, type EditorDiscount, type EditorItem, type EditorService } from "@/components/crm/line-items-editor";
import { customerAddressesAction } from "@/app/(app)/crm-actions";
import { saveEstimateAction } from "./actions";

export type EstimateEditorInitial = {
  id?: string;
  customer: CustomerOption | null;
  lead: { id: string; name: string } | null;
  addressId: string | null;
  title: string;
  message: string;
  terms: string;
  validUntil: string;
  items: EditorItem[];
  discount: EditorDiscount;
  allowSelfBooking: boolean;
  minNoticeHours: number | null;
};

export function EstimateEditor({ initial, services, defaultTaxBps }: { initial: EstimateEditorInitial; services: EditorService[]; defaultTaxBps: number | null }) {
  const [customer, setCustomer] = useState<CustomerOption | null>(initial.customer);
  const [addresses, setAddresses] = useState<{ id: string; label: string; isPrimary: boolean }[]>([]);
  const [addressId, setAddressId] = useState<string | null>(initial.addressId);
  const [items, setItems] = useState<EditorItem[]>(initial.items);
  const [discount, setDiscount] = useState<EditorDiscount>(initial.discount);
  const [title, setTitle] = useState(initial.title);
  const [message, setMessage] = useState(initial.message);
  const [terms, setTerms] = useState(initial.terms);
  const [validUntil, setValidUntil] = useState(initial.validUntil);
  const [selfBook, setSelfBook] = useState(initial.allowSelfBooking);
  const [notice, setNotice] = useState(initial.minNoticeHours?.toString() ?? "24");
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!customer) return;
    let alive = true;
    customerAddressesAction(customer.id).then((a) => {
      if (!alive) return;
      setAddresses(a);
      setAddressId((cur) => (cur && a.some((x) => x.id === cur) ? cur : (a.find((x) => x.isPrimary)?.id ?? a[0]?.id ?? null)));
    });
    return () => {
      alive = false;
    };
  }, [customer]);

  const save = () =>
    start(async () => {
      const r = await saveEstimateAction({
        id: initial.id,
        customerId: customer?.id ?? null,
        leadId: customer ? null : (initial.lead?.id ?? null),
        addressId: customer ? addressId : null,
        title,
        message,
        terms,
        validUntil,
        items: toPayloadItems(items),
        discount: toPayloadDiscount(discount),
        allowSelfBooking: selfBook,
        minNoticeHours: notice === "" ? null : Number(notice),
      });
      if (r && r.ok === false) {
        setErrors(r.fieldErrors ?? {});
        setFormError(r.message ?? "Couldn't save");
        toast.error(r.message ?? "Couldn't save");
      }
    });

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Card>
          <CardHeader title="Customer" />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {initial.lead && !customer ? (
              <Field label="Lead" hint="When they accept, the lead becomes a customer automatically.">
                <Input value={initial.lead.name} readOnly disabled />
              </Field>
            ) : (
              <Field label="Customer" error={errors.customerId} required>
                <CustomerPicker value={customer} onChange={setCustomer} invalid={!!errors.customerId} />
              </Field>
            )}
            {customer && (
              <Field label="Service address" error={errors.addressId}>
                <Select value={addressId ?? ""} onChange={(e) => setAddressId(e.target.value || null)}>
                  {addresses.length === 0 && <option value="">No address on file</option>}
                  {addresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Title" className="sm:col-span-2">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Spring exterior clean" />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Services" />
          <CardBody>
            <LineItemsEditor items={items} onChange={setItems} services={services} discount={discount} onDiscountChange={setDiscount} defaultTaxBps={defaultTaxBps} errors={errors} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Message & terms" />
          <CardBody className="space-y-3">
            <Field label="Message to the customer">
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="Thanks for having us out! Here's what we recommend…" />
            </Field>
            <Field label="Terms" hint="The customer agrees to these when they accept and sign.">
              <Textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={4} />
            </Field>
          </CardBody>
        </Card>
      </div>
      <div className="space-y-5">
        <Card className="xl:sticky xl:top-20">
          <CardHeader title="Options" />
          <CardBody className="space-y-4">
            <Field label="Valid until">
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
            <label className="flex items-start justify-between gap-3 text-[13.5px]">
              <span>
                <span className="font-medium">Let the customer book online</span>
                <span className="block text-[12.5px] text-muted-foreground">They pick an open time when accepting.</span>
              </span>
              <Switch checked={selfBook} onCheckedChange={setSelfBook} aria-label="Allow self booking" />
            </label>
            {selfBook && (
              <Field label="Minimum notice (hours)">
                <Input type="number" min={0} value={notice} onChange={(e) => setNotice(e.target.value)} />
              </Field>
            )}
            <Button className="w-full" size="lg" loading={pending} onClick={save}>
              {initial.id ? "Save changes" : "Save estimate"}
            </Button>
            <p className="text-[12px] text-subtle-foreground">Saving doesn&apos;t send anything. You can review it and send it next.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
