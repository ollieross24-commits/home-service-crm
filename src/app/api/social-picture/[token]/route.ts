import { publicPicture } from "@/server/domain/social/pictures";

/** A picture on a social post, for the service that puts the post up. The address is signed, so it can't be guessed. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const p = await publicPicture((await params).token);
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(p.body as unknown as BodyInit, { headers: { "content-type": p.type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
}
