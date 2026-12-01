"use client";
import { useState } from "react";
import { CheckCircle2, Phone } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Card, CardBody } from "@/components/ui/card";
import { formatPhone } from "@/lib/phone";
import { reportAction } from "./actions";

const KINDS: [string, string, boolean?][] = [
  ["out_of_stock", "Something is sold out"],
  ["lost_money", "It took my money / didn't vend"],
  ["card_reader", "Card or tap payment isn't working"],
  ["not_working", "Machine isn't working"],
  ["rental_issue", "Problem renting or returning", true],
  ["damaged", "Machine is damaged"],
  ["request", "I'd like you to stock something"],
  ["other", "Something else"],
];

export function ReportForm({ token, kiosk, products, phone }: { token: string; kiosk: boolean; products: { slotCode: string; name: string }[]; phone: string | null }) {
  const [kind, setKind] = useState(kiosk ? "rental_issue" : "out_of_stock");
  const [done, setDone] = useState(false);
  const money = kind === "lost_money" || kind === "rental_issue";
  if (done)
    return (
      <Card>
        <CardBody className="py-8 text-center">
          <CheckCircle2 className="mx-auto size-10 text-success" />
          <h2 className="mt-3 text-lg font-semibold">Thanks — we&apos;re on it.</h2>
          <p className="mt-1 text-muted-foreground">If you asked for a refund, we&apos;ll contact you.</p>
        </CardBody>
      </Card>
    );
  return (
    <Card>
      <CardBody>
        <ActionForm action={reportAction} successToast={false} onSuccess={() => setDone(true)} className="space-y-3">
          <FormError />
          <input type="hidden" name="token" value={token} />
          <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-[14px] font-medium">What happened?</legend>
            <div className="space-y-1.5">
              {KINDS.filter(([, , k]) => kiosk || !k).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-[14px] has-[:checked]:border-primary has-[:checked]:bg-primary-soft/40">
                  <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="accent-[var(--primary)]" /> {label}
                </label>
              ))}
            </div>
          </fieldset>
          {(kind === "out_of_stock" || kind === "lost_money") && products.length > 0 && (
            <SelectField name="slotCode" label="Which item?">
              <option value="">Not sure</option>
              {products.map((p) => (
                <option key={p.slotCode} value={p.slotCode}>
                  {p.slotCode} · {p.name}
                </option>
              ))}
            </SelectField>
          )}
          <TextAreaField name="message" label="Details (optional)" rows={2} />
          {money && (
            <>
              <label className="flex items-center gap-2 text-[14px]">
                <input type="checkbox" name="refundRequested" className="size-4 accent-[var(--primary)]" /> I&apos;d like a refund
              </label>
              <TextField name="amount" label="Amount lost ($)" inputMode="decimal" />
            </>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name="contactName" label="Your name (optional)" autoComplete="name" />
            <TextField name="contactPhone" label="Phone (for refunds)" type="tel" autoComplete="tel" />
          </div>
          <TextField name="contactEmail" label="Email (optional)" type="email" autoComplete="email" />
          <SubmitButton className="w-full" size="lg">
            Send
          </SubmitButton>
          {phone && (
            <p className="text-center text-[13px] text-muted-foreground">
              Urgent?{" "}
              <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-primary">
                <Phone className="size-3.5" /> {formatPhone(phone)}
              </a>
            </p>
          )}
        </ActionForm>
      </CardBody>
    </Card>
  );
}
