import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { publicBase } from "@/server/own-address";
import { COURSE_STARTS, newLesson, newSection } from "@/lib/courses";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { courseDetail } from "@/server/domain/courses";
import { courseTalk } from "@/server/domain/courses/talk";
import { getOrganization } from "@/server/domain/organizations";
import { listTags } from "@/server/domain/outbound";
import { requireOutboundPage } from "../../gate";
import { Editor } from "./editor";

export const metadata: Metadata = { title: "Course" };

export default async function CourseEditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; tab?: string }> }) {
  const [{ id }, { from, tab }] = await Promise.all([params, searchParams]);
  const fresh = id === "new";
  const actor = await requireOutboundPage(fresh ? "leads.edit" : "leads.view");
  if (!fresh && !z.uuid().safeParse(id).success) notFound();
  const found = fresh
    ? null
    : await courseDetail(actor, id).catch((e) => {
        if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
        throw e;
      });
  const [org, tags, talk] = await Promise.all([getOrganization(actor), listTags(actor), found ? courseTalk(actor, id) : null]);
  const t = fresh ? COURSE_STARTS.find((x) => x.key === from) : undefined;
  const made = t?.make(org.name) ?? { title: "", summary: "", sections: [newSection("", [newLesson()])] };
  const c = found?.course;
  return (
    <>
      <Link href="/outbound/courses" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Courses
      </Link>
      <Editor
        key={c?.id ?? `new-${from ?? ""}`}
        id={c?.id ?? null}
        live={c?.live ?? false}
        savedSlug={c?.slug ?? null}
        messageKey={c?.key ?? null}
        base={await publicBase(actor.organizationId)}
        tz={actor.timezone}
        canEdit={can(actor, "leads.edit")}
        tab={tab === "people" || tab === "settings" || (tab === "talk" && (found?.course.talk || talk?.posts.length)) ? tab : "lessons"}
        posts={talk?.posts ?? []}
        accent={org.branding?.primaryColor ?? null}
        tags={tags.map((x) => x.tag)}
        start={{
          title: c?.title ?? made.title,
          summary: c?.summary ?? made.summary,
          slug: c?.slug ?? "",
          coverId: c?.coverId ?? "",
          sections: c?.sections ?? made.sections,
          open: c?.open ?? (t ? !t.forClients : false),
          forClients: c?.forClients ?? t?.forClients ?? false,
          inOrder: c?.inOrder ?? false,
          passPercent: String(c?.passPercent ?? 80),
          certificate: c?.certificate ?? false,
          talk: c?.talk ?? false,
          tag: c?.tag ?? "",
        }}
        doneByLesson={found?.doneByLesson ?? {}}
        total={found?.total ?? 0}
        canEmail={found?.canEmail ?? false}
        people={(found?.people ?? []).map((p) => ({ ...p, joinedAt: p.joinedAt.toISOString(), lastSeenAt: p.lastSeenAt?.toISOString() ?? null, completedAt: p.completedAt?.toISOString() ?? null, lessons: p.lessons.map((l) => ({ ...l, doneAt: l.doneAt?.toISOString() ?? null })) }))}
      />
    </>
  );
}
