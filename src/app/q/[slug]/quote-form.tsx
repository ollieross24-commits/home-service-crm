"use client";
import { useState } from "react";
import { CheckCircle2, Phone } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Card, CardBody } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/switch";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { submitQuoteAction } from "./actions";

export function QuoteForm({ slug, org, services, src, embed, tracking, referral }: { slug: string; org: { name: string; phone: string | null; email: string | null; logoUrl: string | null }; services: string[]; src: "qr" | "website"; embed: boolean; tracking?: string | null; referral?: string | null }) {
  const [done, setDone] = useState(false);
  return (
    <div className={cn("mx-auto w-full max-w-xl", embed && "max-w-none")}>
      {!embed && (
        <header className="mb-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {org.logoUrl && <img src={org.logoUrl} alt="" className="mx-auto mb-3 h-14 w-auto" />}
          <h1 className="text-2xl font-semibold">{org.name}</h1>
          <p className="text-muted-foreground">Request a free quote</p>
          {referral && <p className="mx-auto mt-2 w-fit rounded-full bg-primary/10 px-3 py-1 text-[13px] font-medium text-primary">A neighbour sent you here</p>}
        </header>
      )}
      <Card>
        <CardBody>
          {done ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto size-10 text-success" />
              <h2 className="mt-3 text-lg font-semibold">Thanks! We got your request.</h2>
              <p className="mt-1 text-muted-foreground">We&apos;ll be in touch shortly with a quote.</p>
              {org.phone && (
                <a href={`tel:${org.phone}`} className="mt-4 inline-flex items-center gap-1.5 text-primary hover:underline">
                  <Phone className="size-4" /> {formatPhone(org.phone)}
                </a>
              )}
            </div>
          ) : (
            <ActionForm action={submitQuoteAction} successToast={false} onSuccess={() => setDone(true)} className="space-y-3">
              <FormError />
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="src" value={src} />
              {tracking && <input type="hidden" name="t" value={tracking} />}
              {referral && <input type="hidden" name="ref" value={referral} />}
              <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
                <label>
                  Leave this empty <input type="text" name="website" tabIndex={-1} autoComplete="off" />
                </label>
              </div>
              <TextField name="name" label="Your name" autoComplete="name" required />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField name="phone" label="Phone" type="tel" autoComplete="tel" inputMode="tel" />
                <TextField name="email" label="Email" type="email" autoComplete="email" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField name="address" label="Street address" autoComplete="street-address" className="sm:col-span-2" />
                <TextField name="city" label="Town" autoComplete="address-level2" />
              </div>
              {services.length > 0 && (
                <fieldset>
                  <legend className="mb-1.5 text-[13.5px] font-medium">What do you need?</legend>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {services.map((s) => (
                      <label key={s} className="flex items-center gap-2 text-[14px]">
                        <input type="checkbox" name="services[]" value={s} className="size-4 accent-[var(--color-primary)]" /> {s}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <TextAreaField name="message" label="Anything we should know?" rows={3} />
              <label className="flex items-start gap-2 text-[13px] text-muted-foreground">
                <Checkbox name="marketingConsent" className="mt-0.5" />
                <span>Yes, {org.name} may send me occasional offers and seasonal reminders by email or text. I can unsubscribe at any time.</span>
              </label>
              <SubmitButton className="w-full" size="lg">
                Request my quote
              </SubmitButton>
              <p className="text-center text-[12px] text-subtle-foreground">We only use your details to prepare your quote{org.email ? ` · ${org.email}` : ""}.</p>
            </ActionForm>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
