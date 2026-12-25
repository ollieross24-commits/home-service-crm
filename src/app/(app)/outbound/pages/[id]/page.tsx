import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { listBookingTypes, listFields, listOutboundLists, listOwners, listPages, listProducts, listSaved, listTags, pageDetail, shopPreview } from "@/server/domain/outbound";
import { DomainError } from "@/server/domain/_core/errors";
import { can } from "@/server/domain/_core/actor";
import { getOrganization } from "@/server/domain/organizations";
import { appUrl } from "@/lib/app-url";
import { pageAt } from "@/lib/own-address";
import { ownAddress } from "@/server/own-address";
import { DEFAULT_STYLE, TEMPLATES, startForm } from "@/lib/landing-pages";
import { requireOutboundPage } from "../../gate";
import { Editor } from "./editor";

export const metadata: Metadata = { title: "Page" };

export default async function PageEditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ id }, { from }] = await Promise.all([params, searchParams]);
  const fresh = id === "new";
  const actor = await requireOutboundPage(fresh ? "leads.edit" : "leads.view");
  if (!fresh && !z.uuid().safeParse(id).success) notFound();
  const found = fresh
    ? null
    : await pageDetail(actor, id).catch((e) => {
        if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
        throw e;
      });
  const [org, lists, owners, tags, fields, types, pages, products, sells, saved] = await Promise.all([getOrganization(actor), listOutboundLists(actor), listOwners(actor), listTags(actor), listFields(actor), listBookingTypes(actor), listPages(actor), listProducts(actor), shopPreview(actor), listSaved(actor)]);
  const own = await ownAddress(actor.organizationId);
  const t = fresh ? TEMPLATES.find((x) => x.key === from) : undefined;
  const made = t?.make(org.name) ?? { name: "", blocks: [], form: startForm(org.name) };
  const p = found?.page;
  const brand = org.branding?.primaryColor;
  return (
    <>
      <Link href="/outbound/pages" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Pages and forms
      </Link>
      <Editor
        key={p?.id ?? `new-${from ?? ""}`}
        id={p?.id ?? null}
        live={p?.live ?? false}
        savedSlug={p?.slug ?? null}
        base={appUrl()}
        at={pageAt(own ?? appUrl(), !!own)}
        tz={actor.timezone}
        canEdit={can(actor, "leads.edit")}
        start={{
          kind: (p?.kind as "page") ?? t?.kind ?? "page",
          name: p?.name ?? made.name,
          slug: p?.slug ?? "",
          blocks: p?.blocks ?? made.blocks,
          form: p?.form ?? made.form,
          style: p?.style ?? { ...DEFAULT_STYLE, accent: brand && /^#[0-9a-f]{6}$/i.test(brand) ? brand : DEFAULT_STYLE.accent },
          listed: p?.listed ?? false,
          description: p?.description ?? "",
          pixelId: p?.pixelId ?? "",
          tag: p?.tag ?? "",
          listId: p?.listId ?? "",
          ownerId: p?.ownerId ?? "",
        }}
        org={{ name: org.name, phone: org.phone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl, timezone: actor.timezone }}
        lists={lists.map((l) => ({ id: l.id, name: l.name }))}
        owners={owners}
        tags={tags.map((x) => x.tag)}
        fields={fields.filter((f) => ["text", "number", "select"].includes(f.type)).map((f) => ({ key: f.key, label: f.label, type: f.type }))}
        bookings={types.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name }))}
        products={products.map((x) => ({ id: x.id, name: x.live ? x.name : `${x.name} (off sale)` }))}
        sells={sells}
        saved={saved.map((d) => ({ key: d.key, name: d.name, value: d.value }))}
        pages={pages.filter((x) => x.id !== p?.id && x.kind === "page").map((x) => ({ id: x.id, name: x.name }))}
        stats={{ views: found?.views ?? 0, sentIn: found?.sentIn ?? 0 }}
        test={found?.test ? { ...found.test, startedAt: found.test.startedAt?.toISOString() ?? null } : null}
        past={(found?.past ?? []).map((x) => ({ id: x.id, kept: x.kept as "a" | "b", viewsA: x.viewsA, viewsB: x.viewsB, sentA: x.sentA, sentB: x.sentB, endedAt: x.endedAt!.toISOString() }))}
        versionOf={found?.versionOf ?? null}
        people={(found?.people ?? []).map((x) => ({ ...x, createdAt: x.createdAt.toISOString() }))}
      />
    </>
  );
}
