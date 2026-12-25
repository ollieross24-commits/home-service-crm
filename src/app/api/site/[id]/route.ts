import { hostAsked, siteAt } from "@/server/own-address";
import { siteProof } from "@/server/domain/outbound/sites";

/** Shows that an address leads to this Squall. Answers only at the address that was saved for it. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const site = await siteAt(hostAsked(req.headers));
  if (!site || site.id !== id) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(siteProof(site.id), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
