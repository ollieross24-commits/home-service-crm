import { readSharedFile } from "@/server/domain/outbound/files";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

const PRIVATE = { "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };

/** The price list or brochure behind a trigger link. The address is signed, and stops working when the link is deleted. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!(await rateLimit(`shared-file:${(await clientIp()) ?? "none"}`, 60, 60))) return new Response("Too many requests. Wait a minute and open the link again.", { status: 429, headers: PRIVATE });
  const f = await readSharedFile((await params).token);
  if (!f) return new Response("This link doesn't work any more.", { status: 404, headers: PRIVATE });
  return new Response(f.body as unknown as BodyInit, {
    headers: { ...PRIVATE, "content-type": f.type, "content-disposition": `inline; filename="${f.name.replace(/["\\\r\n]/g, "")}"`, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" },
  });
}
