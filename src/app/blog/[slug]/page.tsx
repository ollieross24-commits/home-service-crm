import type { Metadata, Viewport } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BlogFrame, LeadPost, PostList, blogWrap } from "@/components/blog/view";
import { HEADLINE } from "@/components/landing/fonts";
import { cn } from "@/lib/utils";
import { publicBlog } from "@/server/domain/outbound/blog";
import { publicBase } from "@/server/own-address";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ topic?: string | string[]; page?: string | string[] }> };
const load = cache((slug: string, topic: string | undefined, page: number) => publicBlog(slug, { topic, page }));
async function read({ params, searchParams }: Props) {
  const [{ slug }, q] = await Promise.all([params, searchParams]);
  return load(slug, typeof q.topic === "string" ? q.topic : undefined, Number(q.page) || 1);
}
const at = (slug: string, topic: string | null, page: number) => {
  const q = new URLSearchParams({ ...(topic ? { topic } : {}), ...(page > 1 ? { page: String(page) } : {}) }).toString();
  return `/blog/${slug}${q ? `?${q}` : ""}`;
};

export async function generateMetadata(p: Props): Promise<Metadata> {
  const b = await read(p);
  if (!b) return { title: "Page not found", robots: { index: false } };
  const title = b.topic ? `${b.topic} | ${b.blog.title}` : b.blog.title;
  const description = b.blog.intro ?? undefined;
  const base = await publicBase(b.org.id);
  const home = `${base}/blog/${b.blog.slug}`;
  // One topic is part of the whole list, so search engines are sent to the list and to the posts themselves.
  return { title: { absolute: title }, description, robots: { index: !b.topic, follow: true }, alternates: { canonical: `${base}${at(b.blog.slug, b.topic, b.page)}`, types: { "application/rss+xml": `${home}/feed.xml` } }, openGraph: { title, description, siteName: b.org.name, type: "website" } };
}

// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default async function BlogPage(p: Props) {
  const b = await read(p);
  if (!b) notFound();
  const { blog, org, topics, topic, page, pages, posts } = b;
  const h = HEADLINE[blog.style.type];
  const lead = page === 1 && !topic ? posts[0] : null;
  const rest = lead ? posts.slice(1) : posts;
  const tab = "py-1.5 underline-offset-[6px] hover:underline";
  return (
    <div className="[&>div]:min-h-dvh">
      <BlogFrame blog={blog} org={org}>
        <div className={cn(blogWrap, "pb-16 pt-10 @3xl:pb-24 @3xl:pt-16")}>
          <h1 className={cn(h.face, "text-balance text-[34px] leading-[1.08] @3xl:text-[50px]", blog.style.type === "sign" && "text-[44px] leading-none @3xl:text-[64px]")}>{blog.title}</h1>
          {blog.intro && <p className="mt-4 max-w-[56ch] whitespace-pre-wrap text-[18px] leading-relaxed text-muted-foreground">{blog.intro}</p>}
          {topics.length > 1 && (
            <nav aria-label="Topics" className="mt-7 flex flex-wrap gap-x-6 gap-y-1 text-[16px]">
              <Link href={`/blog/${blog.slug}`} aria-current={topic ? undefined : "page"} className={cn(tab, topic ? "text-muted-foreground" : "font-medium underline")}>
                Everything
              </Link>
              {topics.map((t) => (
                <Link key={t} href={at(blog.slug, t, 1)} prefetch={false} aria-current={t === topic ? "page" : undefined} className={cn(tab, t === topic ? "font-medium underline" : "text-muted-foreground")}>
                  {t}
                </Link>
              ))}
            </nav>
          )}
          {lead && (
            <div className="mt-10 @3xl:mt-14">
              <LeadPost post={lead} blog={blog} tz={org.timezone} />
            </div>
          )}
          {rest.length > 0 && (
            <div className={lead ? "mt-12 @3xl:mt-16" : "mt-10"}>
              <PostList posts={rest} blog={blog} tz={org.timezone} />
            </div>
          )}
          {pages > 1 && (
            <nav aria-label="More posts" className="mt-8 flex items-center justify-between gap-4 text-[16px]">
              {page > 1 ? <Link href={at(blog.slug, topic, page - 1)} className="py-2 underline underline-offset-4">Newer posts</Link> : <span />}
              <span className="text-[14.5px] tabular-nums text-muted-foreground">
                Page {page} of {pages}
              </span>
              {page < pages ? <Link href={at(blog.slug, topic, page + 1)} className="py-2 underline underline-offset-4">Older posts</Link> : <span />}
            </nav>
          )}
        </div>
      </BlogFrame>
    </div>
  );
}
