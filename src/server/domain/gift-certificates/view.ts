import "server-only";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { giftCertificates, organizations } from "@/server/db/schema";
import { appUrl } from "@/lib/app-url";
import { formatInTz } from "@/lib/dates";
import { remainingCents, resolveGiftSettings } from "@/lib/gift-certificates";
import type { CertificateView } from "@/components/gift-certificates/certificate-art";

type Org = typeof organizations.$inferSelect;
type Cert = typeof giftCertificates.$inferSelect;

const bare = (url: string | null) => (url ? url.replace(/^https?:\/\//i, "").replace(/\/+$/, "") : null);
const toUrl = (w: string | null) => (w ? (/^https?:\/\//i.test(w) ? w : `https://${w}`) : null);

export async function qrSvgFor(url: string) {
  return QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1c2733", light: "#0000" } });
}

/** What the certificate artwork needs, from the business's settings and one certificate (or sample numbers for the designer). */
export async function certificateView(org: Org, cert: Pick<Cert, "code" | "valueCents" | "usedCents" | "currency" | "issuedOn" | "toName" | "fromName" | "showNames" | "message" | "status">, opts: { absoluteLogo?: boolean } = {}): Promise<CertificateView> {
  const s = resolveGiftSettings(org.settings.giftCertificates, org.name);
  const site = toUrl(org.website);
  const location = [org.city, org.province].filter(Boolean).join(", ");
  return {
    company: org.name,
    logoUrl: org.logoData ? `${opts.absoluteLogo ? appUrl() : ""}/api/logo/${org.id}` : org.logoUrl,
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
    headline: s.headline,
    goodToward: s.goodToward,
    services: s.services,
    terms: s.terms,
    bookLine: s.bookLine,
    signatureLine: s.signatureLine,
    qrSvg: site ? await qrSvgFor(site) : null,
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
  const logo = org.logoData && org.logoType ? { data: Buffer.from(org.logoData, "base64"), type: org.logoType } : null;
  const site = toUrl(org.website);
  return certificatePdf(view, { logo, siteUrl: site });
}
