import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { publicBase } from "@/server/own-address";
import { POST_STARTS } from "@/lib/blog";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { aiReady } from "@/server/domain/ai";
import { getOrganization } from "@/server/domain/organizations";
import { postDetail, postTopics } from "@/server/domain/outbound";
import { requireOutboundPage } from "../../gate";
import { PostEditor } from "./editor";

export const metadata: Metadata = { title: "Post" };

export default async function PostEditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ id }, { from }] = await Promise.all([params, searchParams]);
  const fresh = id === "new";
  const actor = await requireOutboundPage(fresh ? "leads.edit" : "leads.view");
  if (!fresh && !z.uuid().safeParse(id).success) notFound();
  const found = fresh
    ? null
    : await postDetail(actor, id).catch((e) => {
        if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
        throw e;
      });
  const canEdit = can(actor, "leads.edit");
  const [org, { blog, topics }, ai] = await Promise.all([getOrganization(actor), postTopics(actor), canEdit ? aiReady(actor.organizationId) : false]);
  const t = fresh ? POST_STARTS.find((x) => x.key === from) : undefined;
  const p = found?.post;
  return (
    <>
      <Link href="/outbound/blog" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Blog
      </Link>
      <PostEditor
        key={p?.id ?? `new-${from ?? ""}`}
        id={p?.id ?? null}
        publishedAt={p?.publishedAt?.toISOString() ?? null}
        views={found?.views ?? 0}
        base={`${await publicBase(actor.organizationId)}/blog/${blog.slug}`}
        tz={actor.timezone}
        canEdit={canEdit}
        ai={ai}
        topics={topics}
        blog={{ title: blog.title, slug: blog.slug, intro: blog.intro, style: blog.style }}
        org={{ name: org.name, phone: org.phone, timezone: org.timezone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl }}
        start={{ title: p?.title ?? t?.title ?? "", slug: p?.slug ?? "", summary: p?.summary ?? "", body: p?.body ?? t?.body ?? "", coverId: p?.coverId ?? "", coverAlt: p?.coverAlt ?? "", topic: p?.topic ?? t?.topic ?? "", author: p ? (p.author ?? "") : (actor.userName ?? "") }}
      />
    </>
  );
}
