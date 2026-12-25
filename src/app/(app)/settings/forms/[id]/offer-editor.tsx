"use client";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { Offer } from "@/lib/ad-pages";
import { CopyPageButton } from "./parts";

/** What the landing page says beside its form. */
export function OfferEditor({ id, offer, onChange, canEdit }: { id: string; offer: Offer; onChange: (o: Offer) => void; canEdit: boolean }) {
  const set = (patch: Partial<Offer>) => onChange({ ...offer, ...patch });
  return (
    <Card>
      <CardHeader title="The offer" description="Say the same thing your ad says, so people know they're in the right place. It stands beside the form." actions={canEdit && <CopyPageButton id={id} />} />
      <CardBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Headline" htmlFor="of-headline" className="sm:col-span-2">
          <Input id="of-headline" maxLength={120} value={offer.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="House wash and windows, $75 off in May" disabled={!canEdit} />
        </Field>
        <Field label="In a sentence or two" htmlFor="of-detail" className="sm:col-span-2">
          <Textarea id="of-detail" rows={2} maxLength={400} value={offer.detail} onChange={(e) => set({ detail: e.target.value })} placeholder="What they get, where you work and how soon you can come." disabled={!canEdit} />
        </Field>
        <Field label="What's included, one per line (up to 6)" htmlFor="of-points">
          <Textarea id="of-points" rows={4} value={offer.points.join("\n")} onChange={(e) => set({ points: e.target.value.split("\n").slice(0, 6) })} disabled={!canEdit} />
        </Field>
        <Field label="Small print" htmlFor="of-terms">
          <Textarea id="of-terms" rows={4} maxLength={300} value={offer.terms} onChange={(e) => set({ terms: e.target.value })} placeholder="When it ends and who it's for." disabled={!canEdit} />
        </Field>
        <Field label="Picture address (optional)" htmlFor="of-image">
          <Input id="of-image" type="url" value={offer.image} onChange={(e) => set({ image: e.target.value })} placeholder="https://yoursite.com/photo.jpg" disabled={!canEdit} />
        </Field>
        <Field label="What the picture shows" htmlFor="of-alt">
          <Input id="of-alt" maxLength={160} value={offer.imageAlt} onChange={(e) => set({ imageAlt: e.target.value })} disabled={!canEdit} />
        </Field>
        <label className="flex items-center gap-2 text-body sm:col-span-2">
          <Switch checked={offer.showPhone} onCheckedChange={(v) => set({ showPhone: v })} disabled={!canEdit} aria-label="Show your phone number" /> Show your phone number for people who&apos;d rather call
        </label>
      </CardBody>
    </Card>
  );
}
