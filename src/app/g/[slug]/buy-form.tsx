"use client";
import { useMemo, useState, useTransition } from "react";
import { Gift, Mail, Phone, Truck } from "lucide-react";
import { Alert } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { CertificateSide, type CertificateView } from "@/components/gift-certificates/certificate-art";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { startGiftPurchaseAction } from "./actions";

type Cfg = { amounts: number[]; allowCustom: boolean; minDollars: number; maxDollars: number; shippingEnabled: boolean; shippingDollars: number; intro: string };

/** The page customers use to buy a gift certificate. Works on its own link or inside an iframe on the business's website. */
export function BuyForm({ slug, org, open, cfg, embed, preview }: { slug: string; org: { name: string; currency: string; logoUrl: string | null; phone: string | null; email: string | null }; open: boolean; cfg: Cfg; embed: boolean; preview: CertificateView | null }) {
  const [picked, setPicked] = useState<number | "custom">(cfg.amounts[1] ?? cfg.amounts[0] ?? "custom");
  const [custom, setCustom] = useState("");
  const [delivery, setDelivery] = useState<"digital" | "shipped">("digital");
  const [f, setF] = useState({ buyerName: "", buyerEmail: "", toName: "", fromName: "", message: "", recipientEmail: "", name: "", line1: "", line2: "", city: "", province: "", postalCode: "", country: "" });
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const dollars = picked === "custom" ? Number(custom.replace(/[^0-9.]/g, "")) || 0 : picked;
  const valueCents = Math.round(dollars * 100);
  const shipCents = delivery === "shipped" ? Math.round(cfg.shippingDollars * 100) : 0;
  const money = (c: number) => formatMoney(c, org.currency);
  const validAmount = dollars > 0 && (picked !== "custom" || (dollars >= cfg.minDollars && dollars <= cfg.maxDollars));
  const view = useMemo(() => (preview ? { ...preview, valueCents: valueCents || null, toName: f.toName, fromName: f.fromName || f.buyerName, message: f.message, showNames: Boolean(f.toName || f.message) } : null), [preview, valueCents, f.toName, f.fromName, f.buyerName, f.message]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrors({});
    start(async () => {
      const r = await startGiftPurchaseAction(slug, {
        amount: String(dollars),
        buyerName: f.buyerName,
        buyerEmail: f.buyerEmail,
        toName: f.toName,
        fromName: f.fromName,
        message: f.message,
        recipientEmail: f.recipientEmail,
        delivery,
        ship: delivery === "shipped" ? { name: f.name || f.toName || f.buyerName, line1: f.line1, line2: f.line2, city: f.city, province: f.province, postalCode: f.postalCode, country: f.country } : undefined,
        embed,
      });
      const url = (r.data as { url?: string } | undefined)?.url;
      if (r.ok && url) {
        // Stripe can't open inside a frame, so go to the top of the page.
        try {
          window.top!.location.href = url;
        } catch {
          window.location.href = url;
        }
        return;
      }
      setError(r.message ?? "Something went wrong. Please try again.");
      setErrors(r.fieldErrors ?? {});
    });
  };
  const err = (k: string) => errors[k]?.[0];

  return (
    <div className={cn("mx-auto w-full max-w-2xl", embed && "max-w-none")}>
      {!embed && (
        <header className="mb-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {org.logoUrl && <img src={org.logoUrl} alt="" className="mx-auto mb-3 h-14 w-auto" />}
          <h1 className="text-2xl font-semibold">{org.name}</h1>
          <p className="text-muted-foreground">Give the gift of a clean home</p>
        </header>
      )}
      {!open ? (
        <Card>
          <CardBody className="py-10 text-center">
            <Gift className="mx-auto size-9 text-muted-foreground" />
            <h2 className="mt-3 text-lg font-semibold">Gift certificates aren&apos;t on sale online right now</h2>
            <p className="mt-1 text-muted-foreground">Call or email us and we&apos;ll set one up for you.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-4 text-primary">
              {org.phone && (
                <a href={`tel:${org.phone}`} className="inline-flex items-center gap-1.5 hover:underline">
                  <Phone className="size-4" /> {formatPhone(org.phone)}
                </a>
              )}
              {org.email && (
                <a href={`mailto:${org.email}`} className="inline-flex items-center gap-1.5 hover:underline">
                  <Mail className="size-4" /> {org.email}
                </a>
              )}
            </div>
          </CardBody>
        </Card>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {view && (
            <div className="overflow-hidden rounded-xl border border-border shadow-sm">
              <CertificateSide side="front" c={view} />
            </div>
          )}
          {cfg.intro && <p className="text-[14px] text-muted-foreground">{cfg.intro}</p>}
          {error && <Alert tone="danger">{error}</Alert>}
          <Card>
            <CardBody className="space-y-3">
              <h2 className="text-[15px] font-semibold">Amount</h2>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Amount">
                {cfg.amounts.map((a) => (
                  <button key={a} type="button" role="radio" aria-checked={picked === a} onClick={() => setPicked(a)} className={cn("min-w-20 rounded-lg border px-4 py-2.5 text-[15px] font-medium", picked === a ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-surface-2")}>
                    {formatMoney(a * 100, org.currency, { showCents: false })}
                  </button>
                ))}
                {cfg.allowCustom && (
                  <button type="button" role="radio" aria-checked={picked === "custom"} onClick={() => setPicked("custom")} className={cn("rounded-lg border px-4 py-2.5 text-[15px] font-medium", picked === "custom" ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-surface-2")}>
                    Other amount
                  </button>
                )}
              </div>
              {picked === "custom" && (
                <Field label={`Amount (${money(cfg.minDollars * 100)} to ${money(cfg.maxDollars * 100)})`} htmlFor="gamt" error={err("amount")}>
                  <Input id="gamt" inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 175" autoFocus />
                </Field>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-3">
              <h2 className="text-[15px] font-semibold">Who is it for?</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Their name" htmlFor="gto">
                  <Input id="gto" value={f.toName} onChange={set("toName")} placeholder="Optional" />
                </Field>
                <Field label="From" htmlFor="gfrom">
                  <Input id="gfrom" value={f.fromName} onChange={set("fromName")} placeholder="Defaults to your name" />
                </Field>
              </div>
              <Field label="A short message" htmlFor="gmsg">
                <Textarea id="gmsg" rows={2} maxLength={300} value={f.message} onChange={set("message")} placeholder="Happy birthday!" />
              </Field>
              <Field label="Email it straight to them" htmlFor="grec" hint="Optional. We send them the certificate too." error={err("recipientEmail")}>
                <EmailInput id="grec" value={f.recipientEmail} onChange={set("recipientEmail")} placeholder="their@email.com" />
              </Field>
            </CardBody>
          </Card>

          {cfg.shippingEnabled && (
            <Card>
              <CardBody className="space-y-3">
                <h2 className="text-[15px] font-semibold">How should it arrive?</h2>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Delivery">
                  <button type="button" role="radio" aria-checked={delivery === "digital"} onClick={() => setDelivery("digital")} className={cn("rounded-lg border p-3 text-left", delivery === "digital" ? "border-primary bg-primary/10" : "border-border hover:bg-surface-2")}>
                    <span className="flex items-center gap-2 font-medium">
                      <Mail className="size-4" /> Email
                    </span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">Digital copy right away, plus a version to print. Free.</span>
                  </button>
                  <button type="button" role="radio" aria-checked={delivery === "shipped"} onClick={() => setDelivery("shipped")} className={cn("rounded-lg border p-3 text-left", delivery === "shipped" ? "border-primary bg-primary/10" : "border-border hover:bg-surface-2")}>
                    <span className="flex items-center gap-2 font-medium">
                      <Truck className="size-4" /> Mail me a printed one
                    </span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">+ {money(Math.round(cfg.shippingDollars * 100))}. You still get the digital copy now.</span>
                  </button>
                </div>
                {delivery === "shipped" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Mail it to" htmlFor="sname" className="sm:col-span-2">
                      <Input id="sname" value={f.name} onChange={set("name")} placeholder="Name on the envelope" autoComplete="name" />
                    </Field>
                    <Field label="Street address" htmlFor="sl1" className="sm:col-span-2" error={err("ship")}>
                      <Input id="sl1" value={f.line1} onChange={set("line1")} autoComplete="address-line1" required />
                    </Field>
                    <Field label="Apartment, suite (optional)" htmlFor="sl2" className="sm:col-span-2">
                      <Input id="sl2" value={f.line2} onChange={set("line2")} autoComplete="address-line2" />
                    </Field>
                    <Field label="Town or city" htmlFor="sci">
                      <Input id="sci" value={f.city} onChange={set("city")} autoComplete="address-level2" required />
                    </Field>
                    <Field label="Province or state" htmlFor="spr">
                      <Input id="spr" value={f.province} onChange={set("province")} autoComplete="address-level1" />
                    </Field>
                    <Field label="Postal or ZIP code" htmlFor="spo">
                      <Input id="spo" value={f.postalCode} onChange={set("postalCode")} autoComplete="postal-code" required />
                    </Field>
                    <Field label="Country" htmlFor="sco">
                      <Input id="sco" value={f.country} onChange={set("country")} autoComplete="country-name" />
                    </Field>
                  </div>
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardBody className="space-y-3">
              <h2 className="text-[15px] font-semibold">Your details</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Your name" htmlFor="bn" error={err("buyerName")}>
                  <Input id="bn" value={f.buyerName} onChange={set("buyerName")} autoComplete="name" required />
                </Field>
                <Field label="Your email" htmlFor="be" hint="Your receipt and the printable certificate go here." error={err("buyerEmail")}>
                  <EmailInput id="be" value={f.buyerEmail} onChange={set("buyerEmail")} autoComplete="email" required />
                </Field>
              </div>
              <dl className="space-y-1 border-t border-border pt-3 text-[14px]">
                <div className="flex justify-between">
                  <dt>Gift certificate</dt>
                  <dd className="tabular">{validAmount ? money(valueCents) : "—"}</dd>
                </div>
                {shipCents > 0 && (
                  <div className="flex justify-between">
                    <dt>Mailed to you</dt>
                    <dd className="tabular">{money(shipCents)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-[16px] font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular">{validAmount ? money(valueCents + shipCents) : "—"}</dd>
                </div>
              </dl>
              <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!validAmount}>
                Pay {validAmount ? money(valueCents + shipCents) : ""} by card
              </Button>
              <p className="text-center text-[12.5px] text-muted-foreground">Secure payment by Stripe. No expiry date. Not redeemable for cash.</p>
            </CardBody>
          </Card>
        </form>
      )}
    </div>
  );
}
