"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { LineItemsEditor, toPayloadDiscount, toPayloadItems, type EditorDiscount, type EditorItem, type EditorService } from "@/components/crm/line-items-editor";
import { createInvoiceAction } from "../actions";

export function NewInvoiceEditor({ services, defaultTaxBps, defaultDue }: { services: EditorService[]; defaultTaxBps: number | null; defaultDue: string }) {
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [items, setItems] = useState<EditorItem[]>([]);
  const [discount, setDiscount] = useState<EditorDiscount>({ type: "none", value: "" });
  const [notes, setNotes] = useState("");
  const [due, setDue] = useState(defaultDue);
  const [err, setErr] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [pending, start] = useTransition();
  return (
    <div className="space-y-5">
      {err && <Alert tone="danger">{err}</Alert>}
      <Card>
        <CardHeader title="Bill to" />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <Field label="Customer" error={errors.customerId} required>
            <CustomerPicker value={customer} onChange={setCustomer} />
          </Field>
          <Field label="Due date">
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Items" />
        <CardBody>
          <LineItemsEditor items={items} onChange={setItems} services={services} discount={discount} onDiscountChange={setDiscount} defaultTaxBps={defaultTaxBps} allowOptional={false} errors={errors} />
        </CardBody>
      </Card>
      <Card>
        <CardBody>
          <Field label="Note to customer">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </Field>
        </CardBody>
      </Card>
      <div className="flex justify-end">
        <Button
          size="lg"
          loading={pending}
          onClick={() =>
            start(async () => {
              if (!customer) return setErrors({ customerId: ["Choose a customer"] });
              const r = await createInvoiceAction({ customerId: customer.id, items: toPayloadItems(items), discount: toPayloadDiscount(discount), notes, dueDate: due });
              if (r && !r.ok) {
                setErr(r.message ?? "Couldn't save");
                setErrors(r.fieldErrors ?? {});
                toast.error(r.message ?? "Couldn't save");
              }
            })
          }
        >
          Save draft invoice
        </Button>
      </div>
    </div>
  );
}
