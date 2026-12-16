"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CertificateSide, type CertificateView } from "@/components/gift-certificates/certificate-art";
import { Alert } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { GIFT_COLORS, type ResolvedGiftSettings } from "@/lib/gift-certificates";
import { cn } from "@/lib/utils";
import { CopyField } from "../quote-form/copy-field";
import { saveGiftSettingsAction } from "../../gift-certificates/actions";

/** Design the certificate with a live preview, and set up selling them from the business's website. */
export function GiftSettingsEditor({ settings, sample, buyUrl, currency, stripeReady }: { settings: ResolvedGiftSettings & { currency: string }; sample: CertificateView; buyUrl: string; currency: string; stripeReady: boolean }) {
  const [s, setS] = useState(settings);
  const [amounts, setAmounts] = useState(settings.online.amounts.join(", "));
  const [pending, start] = useTransition();
  const [side, setSide] = useState<"front" | "back">("front");
  const set = <K extends keyof ResolvedGiftSettings>(k: K, v: ResolvedGiftSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const setOnline = <K extends keyof ResolvedGiftSettings["online"]>(k: K, v: ResolvedGiftSettings["online"][K]) => setS((p) => ({ ...p, online: { ...p.online, [k]: v } }));
  const parsedAmounts = useMemo(() => amounts.split(/[,\s]+/).map((x) => Number(x.replace(/[^0-9.]/g, ""))).filter((n) => Number.isFinite(n) && n >= 1), [amounts]);
  const view: CertificateView = {
    ...sample,
    code: `${s.prefix || "GC"}-AB12-CD34`,
    color: s.color,
    headline: s.headline || "Gift certificate",
    goodToward: s.goodToward || "Good toward any {company} service",
    services: s.services,
    tagline: s.tagline,
    terms: s.terms || "No expiry date. Not redeemable for cash.",
    bookLine: s.bookLine || "Text to book:",
    signatureLine: s.signatureLine,
  };
  const save = () =>
    start(async () => {
      const r = await saveGiftSettingsAction({
        prefix: s.prefix,
        color: s.color,
        headline: s.headline,
        goodToward: s.goodToward,
        services: s.services,
        tagline: s.tagline,
        terms: s.terms,
        bookLine: s.bookLine,
        signatureLine: s.signatureLine,
        online: { ...s.online, amounts: parsedAmounts.length ? parsedAmounts : undefined },
      });
      if (r.ok) toast.success("Saved");
      else toast.error(r.message ?? "Couldn't save");
    });
  const embed = `<iframe src="${buyUrl}?embed=1" title="Buy a gift certificate" style="width:100%;min-height:820px;border:0"></iframe>`;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Certificate design" description="Every certificate you make or sell uses this look. Each gets its own number, logged under Gift certificates." />
        <CardBody className="space-y-4">
          <div className="sticky top-16 z-10 -mx-1 rounded-lg bg-background/90 p-1 backdrop-blur">
            <div className="mb-2 flex gap-1.5">
              {(["front", "back"] as const).map((x) => (
                <button key={x} type="button" onClick={() => setSide(x)} className={cn("rounded-md px-3 py-1 text-[13px]", side === x ? "bg-surface-2 font-medium" : "text-muted-foreground hover:bg-surface-2")}>
                  {x === "front" ? "Front" : "Back"}
                </button>
              ))}
            </div>
            <div className="overflow-hidden rounded-lg border border-border">
              <CertificateSide side={side} c={view} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Number starts with" htmlFor="gp" hint="Up to 4 letters. Looks like RW-AB12-CD34.">
              <Input id="gp" value={s.prefix} maxLength={4} onChange={(e) => set("prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
            </Field>
            <Field label="Colour" htmlFor="gc">
              <div id="gc" className="flex flex-wrap gap-2">
                {GIFT_COLORS.map((c) => (
                  <button key={c.hex} type="button" aria-label={c.name} aria-pressed={s.color === c.hex} onClick={() => set("color", c.hex)} className={cn("size-8 rounded-full border-2", s.color === c.hex ? "border-foreground" : "border-transparent")} style={{ background: c.hex }} />
                ))}
              </div>
            </Field>
            <Field label="Title" htmlFor="gh">
              <Input id="gh" value={s.headline} maxLength={40} onChange={(e) => set("headline", e.target.value)} />
            </Field>
            <Field label="Under the amount" htmlFor="gg" hint="{company} becomes your business name.">
              <Input id="gg" value={s.goodToward} maxLength={90} onChange={(e) => set("goodToward", e.target.value)} />
            </Field>
            <Field label="Services line" htmlFor="gs" hint="Small line along the bottom of the front.">
              <Input id="gs" value={s.services} maxLength={120} placeholder="Windows · Gutters · Pressure washing" onChange={(e) => set("services", e.target.value)} />
            </Field>
            <Field label="Tagline under your logo" htmlFor="gt">
              <Input id="gt" value={s.tagline} maxLength={80} onChange={(e) => set("tagline", e.target.value)} />
            </Field>
            <Field label="How to book" htmlFor="gb" hint="First step on the back. Your phone number follows it.">
              <Input id="gb" value={s.bookLine} maxLength={60} onChange={(e) => set("bookLine", e.target.value)} />
            </Field>
            <Field label="Fine print" htmlFor="gf">
              <Input id="gf" value={s.terms} maxLength={160} onChange={(e) => set("terms", e.target.value)} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13.5px]">
            <Checkbox checked={s.signatureLine} onCheckedChange={(v) => set("signatureLine", v === true)} /> Print an &quot;Authorized by&quot; signature line on the back
          </label>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sell online" description="A page on your website where customers buy a certificate with a card. They get a receipt, a digital copy and a printable version by email." />
        <CardBody className="space-y-4">
          {!stripeReady && (
            <Alert tone="warning" title="Connect Stripe first">
              Online sales need card payments. <Link href="/settings/billing" className="font-medium underline">Set up card payments</Link>, then turn this on.
            </Alert>
          )}
          <label className="flex items-center gap-2 text-[13.5px] font-medium">
            <Checkbox checked={s.online.enabled} onCheckedChange={(v) => setOnline("enabled", v === true)} /> Let customers buy gift certificates online
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Quick amounts (${currency})`} htmlFor="ga" hint="Up to 8, separated by commas.">
              <Input id="ga" value={amounts} inputMode="decimal" onChange={(e) => setAmounts(e.target.value)} />
            </Field>
            <div className="flex items-end">
              <label className="flex items-center gap-2 pb-2 text-[13.5px]">
                <Checkbox checked={s.online.allowCustom} onCheckedChange={(v) => setOnline("allowCustom", v === true)} /> Also let them type their own amount
              </label>
            </div>
            {s.online.allowCustom && (
              <>
                <Field label="Lowest amount" htmlFor="gmin">
                  <Input id="gmin" type="number" min={1} value={s.online.minDollars} onChange={(e) => setOnline("minDollars", Number(e.target.value) || 1)} />
                </Field>
                <Field label="Highest amount" htmlFor="gmax">
                  <Input id="gmax" type="number" min={1} value={s.online.maxDollars} onChange={(e) => setOnline("maxDollars", Number(e.target.value) || 1)} />
                </Field>
              </>
            )}
          </div>
          <div className="space-y-3 rounded-lg border border-border p-3">
            <label className="flex items-center gap-2 text-[13.5px] font-medium">
              <Checkbox checked={s.online.shippingEnabled} onCheckedChange={(v) => setOnline("shippingEnabled", v === true)} /> Offer to mail a printed certificate
            </label>
            {s.online.shippingEnabled && (
              <Field label={`Extra charge for shipping (${currency})`} htmlFor="gship" hint="Added at checkout when they choose to have it mailed. You get a notification with the address.">
                <Input id="gship" type="number" min={0} step="0.5" value={s.online.shippingDollars} onChange={(e) => setOnline("shippingDollars", Number(e.target.value) || 0)} className="max-w-32" />
              </Field>
            )}
          </div>
          <Field label="Note on the buy page" htmlFor="gi" hint="Optional. For example how long mailing takes.">
            <Textarea id="gi" rows={2} value={s.online.intro} maxLength={300} onChange={(e) => setOnline("intro", e.target.value)} />
          </Field>
          <CopyField label="Link to your buy page" value={buyUrl} openable />
          <CopyField label="Embed on your website" value={embed} multiline />
        </CardBody>
      </Card>
      <div className="flex justify-end">
        <Button loading={pending} onClick={save}>
          Save
        </Button>
      </div>
    </div>
  );
}
