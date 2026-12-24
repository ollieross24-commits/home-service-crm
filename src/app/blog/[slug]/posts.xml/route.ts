import { blogSitemap } from "@/server/domain/outbound/blog";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const body = await blogSitemap((await params).slug);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=600" } });
}
