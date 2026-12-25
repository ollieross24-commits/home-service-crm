import { pageImage } from "@/server/domain/outbound/pictures";

/** A picture on a public page. Public on purpose, and the id can't be guessed. `?small=1` is the copy for lists. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const i = /^[0-9a-f-]{36}$/i.test(id) ? await pageImage(id, new URL(req.url).searchParams.get("small") === "1") : null;
  if (!i) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(i.data, "base64"), { headers: { "content-type": i.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}
