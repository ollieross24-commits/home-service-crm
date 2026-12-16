import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { getGiftSettings } from "@/server/domain/gift-certificates";
import { certificateView, giftQrTarget, loadOrg } from "@/server/domain/gift-certificates/view";
import { appUrl } from "@/lib/app-url";
import { cardAccountFor } from "@/server/domain/payments";
import { GiftSettingsEditor } from "./editor";

export const metadata: Metadata = { title: "Gift certificates" };

export default async function GiftCertificateSettings() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const [s, org] = await Promise.all([getGiftSettings(actor), loadOrg(actor.organizationId)]);
  if (!org) return null;
  const sample = await certificateView(org, { code: `${s.prefix}-AB12-CD34`, valueCents: 10000, usedCents: 0, currency: org.currency, issuedOn: new Date().toISOString().slice(0, 10), toName: "", fromName: "", showNames: false, message: "", status: "active" });
  const qr = giftQrTarget(org);
  const buyUrl = `${appUrl()}/g/${org.slug}`;
  return <GiftSettingsEditor
      settings={s}
      sample={sample}
      buyUrl={buyUrl}
      currency={org.currency}
      stripeReady={cardAccountFor(org) !== null}
      qr={{ url: qr.url, source: qr.source }}
      logos={{ business: org.logoData ? `/api/logo/${org.id}` : org.logoUrl, custom: org.giftLogoData ? `/api/gift-logo/${org.id}?v=${org.giftLogoData.length.toString(36)}` : null }}
      signature={org.giftSignatureData ? `/api/gift-signature/${org.id}?v=${org.giftSignatureData.length.toString(36)}` : null}
    />;
}
