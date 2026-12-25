import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { after } from "next/server";
import { PostView } from "@/components/blog/view";
import { countPostView, publicPost } from "@/server/domain/outbound/blog";
import { publicBase } from "@/server/own-address";
import { isVisit } from "@/server/visits";

type Props = { params: Promise<{ slug: string; post: string }> };
const load = cache(publicPost);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, post } = await params;
  const f = await load(slug, post);
  if (!f || f.moved !== null) return { title: "Page not found", robots: { index: false } };
  const { post: p, blog, org } = f;
  const base = await publicBase(org.id);
  const images = p.coverId ? [`${base}/api/page-image/${p.coverId}`] : undefined;
  return {
    title: { absolute: `${p.title} | ${org.name}` },
    description: p.description,
    robots: { index: true, follow: true },
    alternates: { canonical: `${base}/blog/${blog.slug}/${p.slug}`, types: { "application/rss+xml": `${base}/blog/${blog.slug}/feed.xml` } },
    openGraph: { title: p.title, description: p.description, siteName: org.name, type: "article", publishedTime: p.publishedAt.toISOString(), modifiedTime: p.updatedAt.toISOString(), authors: p.author ? [p.author] : undefined, images },
  };
}

// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default async function PostPage({ params }: Props) {
  const { slug, post } = await params;
  const f = await load(slug, post);
  if (!f) notFound();
  if (f.moved !== null) permanentRedirect(`/blog/${encodeURIComponent(slug)}/${f.moved}`);
  const { post: p, blog, org } = f;
  if (isVisit(await headers())) after(() => countPostView(p.id, org.id, org.timezone).catch((e) => console.error(e)));
  const base = await publicBase(org.id);
  const about = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.title,
    description: p.description,
    datePublished: p.publishedAt.toISOString(),
    dateModified: p.updatedAt.toISOString(),
    mainEntityOfPage: `${base}/blog/${blog.slug}/${p.slug}`,
    ...(p.coverId ? { image: `${base}/api/page-image/${p.coverId}` } : {}),
    author: p.author ? { "@type": "Person", name: p.author } : { "@type": "Organization", name: org.name },
    publisher: { "@type": "Organization", name: org.name },
  };
  return (
    <div className="[&>div]:min-h-dvh">
      {/* A post's own words can't close this tag, because every "<" in them is written as a code. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(about).replaceAll("<", "\\u003c") }} />
      <PostView blog={blog} org={org} post={p} more={f.more} next={f.next} />
    </div>
  );
}
