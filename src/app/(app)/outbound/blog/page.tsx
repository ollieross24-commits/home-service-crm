import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { publicBase } from "@/server/own-address";
import { POST_STARTS, postState } from "@/lib/blog";
import { formatInTz } from "@/lib/dates";
import { can } from "@/server/domain/_core/actor";
import { blogHome } from "@/server/domain/outbound";
import { requireOutboundPage } from "../gate";
import { YourBlog } from "./your-blog";

export const metadata: Metadata = { title: "Blog" };

export default async function BlogAdminPage() {
  const actor = await requireOutboundPage("leads.view");
  const { blog, posts, pages, books } = await blogHome(actor);
  const edit = can(actor, "leads.edit");
  return (
    <>
      <PageHeader title="Blog" description="Answer what prospects type into Google, then send the same post after a call." />
      <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
        <Card className="self-start">
          {posts.length === 0 ? (
            <EmptyState title="No posts yet" description="Start from an outline on this page. Nobody can see your blog until the first post is out." />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Post</TH>
                  <TH className="text-right">Visits</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {posts.map((p) => {
                  const state = postState(p.publishedAt);
                  return (
                    <TR key={p.id}>
                      <TD className="sm:min-w-52">
                        <Link href={`/outbound/blog/${p.id}`} className="font-medium hover:underline">
                          {p.title}
                        </Link>
                        <p className="text-[12.5px] text-muted-foreground">
                          {[state === "draft" ? `Changed ${formatInTz(p.updatedAt, actor.timezone, "MMM d")}` : formatInTz(p.publishedAt!, actor.timezone, state === "waiting" ? "EEE MMM d, h:mm a" : "MMM d, yyyy"), p.topic].filter(Boolean).join(", ")}
                        </p>
                      </TD>
                      <TD className="text-right tabular-nums">{state === "live" || p.views ? p.views : "–"}</TD>
                      <TD className="text-right">
                        <Badge tone={state === "live" ? "success" : state === "waiting" ? "info" : "neutral"}>{state === "live" ? "Out" : state === "waiting" ? "Planned" : "Draft"}</Badge>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </Card>
        <div className="space-y-4 self-start">
          {edit && (
            <Card>
              <CardHeader title="Write a new one" />
              <ul className="divide-y divide-border">
                {[...POST_STARTS, { key: "blank", name: "Empty post", what: "For when you already know what to say." }].map((t) => (
                  <li key={t.key} className="px-5 py-3.5">
                    <Link href={`/outbound/blog/new?from=${t.key}`} className="text-[14px] font-medium hover:underline">
                      {t.name}
                    </Link>
                    <p className="text-[12.5px] leading-5 text-muted-foreground">{t.what}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <YourBlog
            base={await publicBase(actor.organizationId)}
            live={posts.some((p) => postState(p.publishedAt) === "live")}
            canEdit={edit}
            pages={pages}
            books={books}
            blog={{ title: blog.title, slug: blog.slug, intro: blog.intro ?? "", style: blog.style, next: blog.nextPageId ? `page:${blog.nextPageId}` : blog.bookingId ? `book:${blog.bookingId}` : "", nextTitle: blog.nextTitle ?? "", nextBody: blog.nextBody ?? "", nextButton: blog.nextButton ?? "" }}
          />
        </div>
      </div>
    </>
  );
}
