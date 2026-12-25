import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { publicBase } from "@/server/own-address";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { listCourses } from "@/server/domain/courses";
import { getOrganization } from "@/server/domain/organizations";
import { draftOf } from "@/lib/shop-options";
import { listBookingTypes, listTags, productDetail, shopHome } from "@/server/domain/outbound";
import { requireOutboundPage } from "../../gate";
import { ProductEditor } from "./editor";

export const metadata: Metadata = { title: "Product" };

export default async function ProductEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const fresh = id === "new";
  const actor = await requireOutboundPage(fresh ? "leads.edit" : "leads.view");
  if (!fresh && !z.uuid().safeParse(id).success) notFound();
  const found = fresh
    ? null
    : await productDetail(actor, id).catch((e) => {
        if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
        throw e;
      });
  const [org, home, courses, bookings, tags] = await Promise.all([getOrganization(actor), shopHome(actor), listCourses(actor), listBookingTypes(actor), listTags(actor)]);
  const p = found?.product;
  const { shop } = home;
  return (
    <>
      <Link href="/outbound/shop?tab=products" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Shop
      </Link>
      <ProductEditor
        key={p?.id ?? "new"}
        id={p?.id ?? null}
        live={p?.live ?? false}
        sold={found?.sold ?? 0}
        base={`${await publicBase(actor.organizationId)}/shop/${shop.slug}`}
        canEdit={can(actor, "leads.edit")}
        chargesTax={home.chargesTax}
        shop={{ title: shop.title, slug: shop.slug, intro: shop.intro, style: shop.style, live: shop.live }}
        org={{ name: org.name, phone: org.phone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl }}
        till={{ shopId: shop.id, currency: home.currency, shippingCents: shop.shippingCents, terms: shop.terms }}
        courses={courses.map((c) => ({ id: c.id, name: c.live ? c.title : `${c.title} (not open)` }))}
        bookings={bookings.filter((b) => !b.priceCents).map((b) => ({ id: b.id, name: b.active ? b.name : `${b.name} (off)` }))}
        others={home.products.filter((x) => x.id !== p?.id).map((x) => ({ id: x.id, name: x.live ? x.name : `${x.name} (off sale)` }))}
        tags={tags.map((t) => t.tag)}
        start={{
          name: p?.name ?? "", slug: p?.slug ?? "", summary: p?.summary ?? "", body: p?.body ?? "", imageId: p?.imageId ?? "", imageAlt: p?.imageAlt ?? "", price: p ? (p.priceCents / 100).toFixed(2) : "", every: (p?.every ?? "") as "" | "month" | "year", payments: p?.payments ? String(p.payments) : "", taxable: p?.taxable ?? true, ships: p?.ships ?? false,
          stock: p?.stock != null ? String(p.stock) : "", stockWas: p?.stock != null ? String(p.stock) : "", ...draftOf(p?.options ?? [], p?.choices ?? []), listed: p?.listed ?? true, thanks: p?.thanks ?? "", link: p?.link ?? "", linkLabel: p?.linkLabel ?? "", courseId: p?.courseId ?? "", bookingId: p?.bookingId ?? "", tag: p?.tag ?? "", addonId: p?.addonId ?? "", addonText: p?.addonText ?? "",
        }}
      />
    </>
  );
}
