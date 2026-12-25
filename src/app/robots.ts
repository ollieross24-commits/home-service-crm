import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { liveBlogs } from "@/server/domain/outbound/blog";
import { hostAsked, siteAt } from "@/server/own-address";

/** Read on every request, because a blog opens with its first post. */
export const dynamic = "force-dynamic";

/** Search engines may look everywhere (private pages ask for a sign-in), and learn here where each blog lists its posts. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = hostAsked(await headers());
  // Google stops looking at the whole site while this file gives an error, so it never does.
  // On an agency's own address, only its own blog is named.
  const blogs = await siteAt(host).then((s) => liveBlogs(s?.organizationId)).catch((e) => (console.error(e), []));
  return { rules: { userAgent: "*", allow: "/" }, sitemap: blogs.map((b) => `${b.home}/posts.xml`) };
}
