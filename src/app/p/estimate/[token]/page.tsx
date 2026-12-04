import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicEstimate } from "@/server/domain/estimates";
import { formatInTz } from "@/lib/dates";
import { PublicEstimate } from "./public-estimate";
import { resolveDocStyle } from "@/lib/doc-style";

export const metadata: Metadata = { title: "Your estimate" };

export default async function PublicEstimatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getPublicEstimate(token);
  if (!data) notFound();
  const { estimate: e, org, items, recipient, address, expired } = data;
  return (
    <PublicEstimate
      token={token}
      status={expired ? "expired" : e.status}
      tz={org.timezone}
      org={{ name: org.name, phone: org.phone, email: org.email, website: org.website, logoUrl: org.logoUrl, taxNumber: org.taxNumber, addressLine1: org.addressLine1, city: org.city, province: org.province, postalCode: org.postalCode }}
      docStyle={resolveDocStyle(org.settings.documents, org.branding?.primaryColor)}
      estimate={{
        number: e.number,
        title: e.title,
        date: formatInTz(e.createdAt, org.timezone, "MMMM d, yyyy"),
        validUntil: e.validUntil,
        message: e.message,
        terms: e.terms,
        discountType: e.discountType,
        discountValue: e.discountValue,
        allowSelfBooking: e.allowSelfBooking,
        acceptedAt: e.acceptedAt?.toISOString() ?? null,
      }}
      recipient={recipient ? { name: recipient.name, email: recipient.email } : null}
      address={address ? [address.line1, address.city, address.province].filter(Boolean).join(", ") : null}
      items={items.map((i) => ({ id: i.id, name: i.name, description: i.description, quantity: Number(i.quantity), unitPriceCents: i.unitPriceCents, lineTotalCents: i.lineTotalCents, optional: i.optional, selected: i.selected, taxRateBps: i.taxRateBps }))}
    />
  );
}
