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
import { shade, type ResolvedGiftSettings } from "@/lib/gift-certificates";
import { cn } from "@/lib/utils";
import { CopyField } from "../quote-form/copy-field";
import { ColorField } from "./color-field";
import { GiftLogoPicker } from "./logo-picker";
import { SignaturePad } from "./signature-pad";
import { saveGiftSettingsAction } from "../../gift-certificates/actions";

/** Design the certificate with a live preview, and set up selling them from the business's website. */
const QR_SOURCE: Record<string, string> = {
  website: "your website (it follows the website in Settings → Company)",
  shop: "your online gift certificate page (you haven't added a website yet)",
  quote: "your request-a-quote page (you haven't added a website yet)",
  booking: "your request-a-quote page",
  custom: "the address you entered",
  off: "nothing, the QR code is turned off",
};

export function GiftSettingsEditor({ settings, sample, buyUrl, currency, stripeReady, qr, logos, signature }: { settings: ResolvedGiftSettings & { currency: string }; sample: CertificateView; buyUrl: string; currency: string; stripeReady: boolean; qr: { url: string | null; source: string }; logos: { business: string | null; custom: string | null }; signature: string | null }) {
  const [s, setS] = useState(settings);
  const [customLogo, setCustomLogo] = useState(logos.custom);
  const [sig, setSig] = useState(signature);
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
    color2: s.color2,
    background: s.background,
    accent: s.accent,
    font: s.font,
    hideLogo: s.logoMode === "none",
    logoUrl: s.logoMode === "custom" ? customLogo : s.logoMode === "none" ? null : logos.business,
    showWebsite: s.showWebsite,
    step2: s.step2,
    step3: s.step3,
    qrCaption: s.qrCaption,
    qrSvg: s.showQr ? sample.qrSvg : null,
    headline: s.headline || "Gift certificate",
    goodToward: s.goodToward || "Good toward any {company} service",
    services: s.services,
    tagline: s.tagline,
    terms: s.terms || "No expiry date. Not redeemable for cash.",
    bookLine: s.bookLine || "Text to book:",
    signatureLine: s.signatureLine,
    signerName: s.signerName,
    signatureUrl: sig,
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
        signerName: s.signerName,
        color2: s.color2,
        accent: s.accent,
        background: s.background,
        font: s.font,
        logoMode: s.logoMode,
        showWebsite: s.showWebsite,
        step2: s.step2,
        step3: s.step3,
        showQr: s.showQr,
        qrTarget: s.qrTarget,
        qrUrl: s.qrUrl,
        qrCaption: s.qrCaption,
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
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField label="Main colour" value={s.color} onChange={(v) => /^#[0-9a-f]{6}$/.test(v) && set("color", v)} />
            <div className="space-y-2">
              <label className="text-[13px] font-medium">Background</label>
              <div className="flex gap-1.5">
                {(["gradient", "solid"] as const).map((b) => (
                  <button key={b} type="button" aria-pressed={s.background === b} onClick={() => set("background", b)} className={cn("rounded-md border px-3 py-1.5 text-[13px]", s.background === b ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-surface-2")}>
                    {b === "gradient" ? "Gradient" : "One colour"}
                  </button>
                ))}
              </div>
            </div>
            {s.background === "gradient" && <ColorField label="Gradient ends in" value={s.color2} onChange={(v) => set("color2", v)} auto={shade(s.color, -0.45)} autoHint="Automatic: a darker shade of your main colour." />}
            <ColorField label="Back of the card: border and headings" value={s.accent} onChange={(v) => set("accent", v)} auto={shade(s.color, -0.35)} autoHint="Automatic: a dark shade of your main colour." />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-[13px] font-medium">Logo</label>
              <div className="flex flex-wrap gap-1.5">
                {([["business", "My business logo"], ["custom", "A different logo"], ["none", "No logo"]] as const).map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={s.logoMode === k} onClick={() => set("logoMode", k)} className={cn("rounded-md border px-3 py-1.5 text-[13px]", s.logoMode === k ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-surface-2")}>
                    {l}
                  </button>
                ))}
              </div>
              {s.logoMode === "business" && !logos.business && (
                <p className="text-[12.5px] text-muted-foreground">
                  No logo yet, so your first initial shows. Add one in <Link href="/settings" className="text-primary underline">Settings → Company</Link>, or upload a different one here.
                </p>
              )}
              {s.logoMode === "custom" && <GiftLogoPicker src={customLogo} onChange={setCustomLogo} />}
            </div>
            <div className="space-y-2">
              <label className="text-[13px] font-medium">Lettering</label>
              <div className="flex gap-1.5">
                {([["sans", "Modern"], ["serif", "Classic"]] as const).map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={s.font === k} onClick={() => set("font", k)} className={cn("rounded-md border px-3 py-1.5 text-[13px]", s.font === k ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-surface-2")} style={{ fontFamily: k === "serif" ? "Georgia, serif" : undefined }}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Number starts with" htmlFor="gp" hint="Up to 4 letters. Looks like RW-AB12-CD34.">
              <Input id="gp" value={s.prefix} maxLength={4} onChange={(e) => set("prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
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
            <Field label="Slogan under your logo" htmlFor="gt" hint="Shows on both sides. Leave blank to hide it.">
              <Input id="gt" value={s.tagline} maxLength={80} onChange={(e) => set("tagline", e.target.value)} />
            </Field>
            <Field label="Step 1 on the back" htmlFor="gb" hint="Your business phone number prints under it.">
              <Input id="gb" value={s.bookLine} maxLength={60} onChange={(e) => set("bookLine", e.target.value)} />
            </Field>
            <Field label="Step 2" htmlFor="gs2" hint="Put **two stars** around words to make them bold.">
              <Input id="gs2" value={s.step2} maxLength={120} onChange={(e) => set("step2", e.target.value)} />
            </Field>
            <Field label="Step 3" htmlFor="gs3">
              <Input id="gs3" value={s.step3} maxLength={160} onChange={(e) => set("step3", e.target.value)} />
            </Field>
            <Field label="Fine print" htmlFor="gf">
              <Input id="gf" value={s.terms} maxLength={160} onChange={(e) => set("terms", e.target.value)} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13.5px]">
            <Checkbox checked={s.showWebsite} onCheckedChange={(v) => set("showWebsite", v === true)} /> Print your website address on the card
          </label>
          <label className="flex items-center gap-2 text-[13.5px]">
            <Checkbox checked={s.signatureLine} onCheckedChange={(v) => set("signatureLine", v === true)} /> Print an &quot;Authorized by&quot; signature line on the back
          </label>
          {s.signatureLine && (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <p className="text-[13.5px] font-medium">Your signature</p>
              <SignaturePad src={sig} onChange={setSig} />
              <Field label="Name under it (optional)" htmlFor="gsn" hint="Printed after “Authorized by”, e.g. Jane Ross, Owner. With a signature, the “Based in” line is left off to make room.">
                <Input id="gsn" value={s.signerName} maxLength={60} onChange={(e) => set("signerName", e.target.value)} />
              </Field>
            </div>
          )}
          <div className="space-y-3 rounded-lg border border-border p-3">
            <label className="flex items-center gap-2 text-[13.5px] font-medium">
              <Checkbox checked={s.showQr} onCheckedChange={(v) => set("showQr", v === true)} /> QR code on the back
            </label>
            {s.showQr && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {([["website", "My website (automatic)"], ["booking", "My quote page"], ["custom", "Another address"]] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={s.qrTarget === k} onClick={() => set("qrTarget", k)} className={cn("rounded-md border px-3 py-1.5 text-[13px]", s.qrTarget === k ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-surface-2")}>
                      {l}
                    </button>
                  ))}
                </div>
                {s.qrTarget === "custom" && (
                  <Field label="Web address" htmlFor="gqu">
                    <Input id="gqu" value={s.qrUrl} placeholder="https://example.com/gift-cards" onChange={(e) => set("qrUrl", e.target.value)} />
                  </Field>
                )}
                <Field label="Words next to the code" htmlFor="gqc">
                  <Input id="gqc" value={s.qrCaption} maxLength={80} onChange={(e) => set("qrCaption", e.target.value)} />
                </Field>
                <p className="text-[12.5px] text-muted-foreground">
                  Right now the code opens {QR_SOURCE[qr.source] ?? "your website"}
                  {qr.url ? `: ${qr.url}` : ""}. Save to update the preview after changing this.
                </p>
              </>
            )}
          </div>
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
