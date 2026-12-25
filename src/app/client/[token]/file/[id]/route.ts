import { clientFile } from "@/server/domain/outbound/portal";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

const PRIVATE = { "x-robots-tag": "noindex", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };

/** A file somebody put on this client's page. It stops with the link to the page, or when it's taken off. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  if (!(await rateLimit(`client-file:${(await clientIp()) ?? "none"}`, 60, 60))) return new Response("Too many requests. Wait a minute and open the file again.", { status: 429, headers: PRIVATE });
  const { token, id } = await params;
  const f = await clientFile(token, id);
  if (!f) return new Response("This file isn't here any more.", { status: 404, headers: PRIVATE });
  // A name can have letters a header can't carry, so it goes along twice: plain, and in full.
  const plain = f.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return new Response(f.body as unknown as BodyInit, {
    headers: { ...PRIVATE, "content-type": f.inline ? f.type : "application/octet-stream", "content-disposition": `${f.inline ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`, "cache-control": "private, no-store" },
  });
}
