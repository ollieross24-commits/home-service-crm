import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/app-url";
import { liveBlogs } from "@/server/domain/outbound/blog";

/** Read on every request, because a blog opens with its first post. */
export const dynamic = "force-dynamic";

/** Search engines may look everywhere (private pages ask for a sign-in), and learn here where each blog lists its posts. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  // Google stops looking at the whole site while this file gives an error, so it never does.
  const blogs = await liveBlogs().catch((e) => (console.error(e), []));
  return { rules: { userAgent: "*", allow: "/" }, sitemap: blogs.map((slug) => `${appUrl()}/blog/${slug}/posts.xml`) };
}
