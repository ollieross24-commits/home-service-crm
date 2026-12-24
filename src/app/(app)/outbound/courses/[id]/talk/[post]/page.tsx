import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { talkDetail } from "@/server/domain/courses/talk";
import { requireOutboundPage } from "../../../../gate";
import { Thread } from "./thread";

export const metadata: Metadata = { title: "Discussion" };

export default async function AgencyThreadPage({ params }: { params: Promise<{ id: string; post: string }> }) {
  const { id, post } = await params;
  const actor = await requireOutboundPage("leads.view");
  if (![id, post].every((x) => z.uuid().safeParse(x).success)) notFound();
  const t = await talkDetail(actor, id, post).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  return (
    <>
      <Link href={`/outbound/courses/${id}?tab=talk`} className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> {t.course.title}
      </Link>
      <Thread {...t} canEdit={can(actor, "leads.edit")} />
    </>
  );
}
