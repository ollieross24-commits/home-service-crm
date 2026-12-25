import { disposition } from "@/lib/shared-files";
import { clientFile } from "@/server/domain/outbound/portal";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

const PRIVATE = { "x-robots-tag": "noindex", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };

/** A file somebody put on this client's page. It stops with the link to the page, or when it's taken off. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  if (!(await rateLimit(`client-file:${(await clientIp()) ?? "none"}`, 60, 60))) return new Response("Too many requests. Wait a minute and open the file again.", { status: 429, headers: PRIVATE });
  const { token, id } = await params;
  const f = await clientFile(token, id);
  if (!f) return new Response("This file isn't here any more.", { status: 404, headers: PRIVATE });
  return new Response(f.body as unknown as BodyInit, {
    headers: { ...PRIVATE, "content-type": f.inline ? f.type : "application/octet-stream", "content-disposition": disposition(f.name, f.inline), "cache-control": "private, no-store" },
  });
}
