import "server-only";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { giftCertificates, organizations } from "@/server/db/schema";
import { appUrl } from "@/lib/app-url";
import { formatInTz } from "@/lib/dates";
import { remainingCents, resolveGiftSettings } from "@/lib/gift-certificates";
import { quoteFormUrl } from "../quote-form";
import type { CertificateView } from "@/components/gift-certificates/certificate-art";

type Org = typeof organizations.$inferSelect;
type Cert = typeof giftCertificates.$inferSelect;

const bare = (url: string | null) => (url ? url.replace(/^https?:\/\//i, "").replace(/\/+$/, "") : null);
const toUrl = (w: string | null) => (w ? (/^https?:\/\//i.test(w) ? w : `https://${w}`) : null);

export async function qrSvgFor(url: string) {
  return QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1c2733", light: "#0000" } });
}

/**
 * Where the QR code on the back points. By default the business's own website, so it follows whatever is in
 * Settings → Company; a business with no website gets its online-sales page or its quote form instead, so there's always something to scan.
 */
export function giftQrTarget(org: Org): { url: string | null; auto: boolean; source: "website" | "shop" | "quote" | "custom" | "booking" | "off" } {
  const s = resolveGiftSettings(org.settings.giftCertificates, org.name);
  if (!s.showQr) return { url: null, auto: false, source: "off" };
  if (s.qrTarget === "custom" && s.qrUrl) return { url: s.qrUrl, auto: false, source: "custom" };
  if (s.qrTarget === "booking") return { url: quoteFormUrl(org.slug, "qr"), auto: false, source: "booking" };
  const site = toUrl(org.website);
  if (site) return { url: site, auto: true, source: "website" };
  if (s.online.enabled) return { url: `${appUrl()}/g/${org.slug}`, auto: true, source: "shop" };
  return { url: quoteFormUrl(org.slug, "qr"), auto: true, source: "quote" };
}

/** What the certificate artwork needs, from the business's settings and one certificate (or sample numbers for the designer). */
export async function certificateView(org: Org, cert: Pick<Cert, "code" | "valueCents" | "usedCents" | "currency" | "issuedOn" | "toName" | "fromName" | "showNames" | "message" | "status">, opts: { absoluteLogo?: boolean } = {}): Promise<CertificateView> {
  const s = resolveGiftSettings(org.settings.giftCertificates, org.name);
  const qr = giftQrTarget(org);
  const location = [org.city, org.province].filter(Boolean).join(", ");
  return {
    company: org.name,
    logoUrl: s.logoMode === "custom" && org.giftLogoData ? `${opts.absoluteLogo ? appUrl() : ""}/api/gift-logo/${org.id}?v=${org.giftLogoData.length.toString(36)}` : s.logoMode === "none" ? null : org.logoData ? `${opts.absoluteLogo ? appUrl() : ""}/api/logo/${org.id}` : org.logoUrl,
    hideLogo: s.logoMode === "none",
    tagline: s.tagline,
    website: bare(org.website),
    phone: org.phone,
    location: location || null,
    code: cert.code,
    valueCents: cert.valueCents,
    remainingCents: cert.valueCents == null ? null : remainingCents({ valueCents: cert.valueCents, usedCents: cert.usedCents }),
    currency: cert.currency || org.currency,
    issued: cert.issuedOn ? formatInTz(new Date(`${cert.issuedOn}T12:00:00Z`), "UTC", "MMM d, yyyy") : null,
    toName: cert.toName,
    fromName: cert.fromName,
    showNames: cert.showNames,
    message: cert.message,
    color: s.color,
    color2: s.color2,
    background: s.background,
    accent: s.accent,
    font: s.font,
    showWebsite: s.showWebsite,
    step2: s.step2,
    step3: s.step3,
    qrCaption: s.qrCaption,
    headline: s.headline,
    goodToward: s.goodToward,
    services: s.services,
    terms: s.terms,
    bookLine: s.bookLine,
    signatureLine: s.signatureLine,
    signerName: s.signerName,
    signatureUrl: org.giftSignatureData ? `${opts.absoluteLogo ? appUrl() : ""}/api/gift-signature/${org.id}?v=${org.giftSignatureData.length.toString(36)}` : null,
    qrSvg: qr.url ? await qrSvgFor(qr.url) : null,
    qrUrl: qr.url,
    void: cert.status === "void",
  };
}

export async function loadOrg(orgId: string) {
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, orgId));
  return o ?? null;
}

/** The certificate as a printable PDF (front and back). `cert` must already be one the caller may see. */
export async function renderCertificatePdf(org: Org, cert: Cert) {
  const { certificatePdf } = await import("./pdf");
  const view = await certificateView(org, cert);
  const mode = resolveGiftSettings(org.settings.giftCertificates, org.name).logoMode;
  const logo = mode === "none" ? null : mode === "custom" && org.giftLogoData && org.giftLogoType ? { data: Buffer.from(org.giftLogoData, "base64"), type: org.giftLogoType } : org.logoData && org.logoType ? { data: Buffer.from(org.logoData, "base64"), type: org.logoType } : null;
  const signature = org.giftSignatureData && org.giftSignatureType ? { data: Buffer.from(org.giftSignatureData, "base64"), type: org.giftSignatureType } : null;
  return certificatePdf(view, { logo, signature });
}
