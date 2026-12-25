import { SEND_LIMIT } from "@/lib/file-requests";
import { toResult } from "@/server/domain/_core/command";
import { takeClientFile } from "@/server/domain/outbound/portal";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

const no = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** A client sends a file from their page. The link to the page is what lets them, so it's checked before anything is kept. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!(await rateLimit(`client-send-ip:${(await clientIp()) ?? "none"}`, 60, 600))) return no("That's a lot of files at once. Wait ten minutes and send the rest.", 429);
  const length = Number(req.headers.get("content-length"));
  if (!(length > 0)) return no("That didn't come through. Try again.", 411);
  if (length > SEND_LIMIT + 20_000) return no("That file is over 4 MB.", 413);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return no("That didn't come through. Try again.", 400);
  try {
    const { name } = await takeClientFile((await params).token, {
      requestId: String(form.get("request") ?? "") || null,
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      first: form.get("first") === "1",
      count: Math.min(50, Math.max(1, Math.trunc(Number(form.get("count"))) || 1)),
    });
    return Response.json({ name }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const r = toResult(e);
    if (r.ok) return no("That didn't work. Try again.", 500);
    if (r.error.code === "NOT_FOUND") return no("This page has moved or was closed. Reload it to see what happened.", 404);
    return no(r.error.message, r.error.code === "VALIDATION" ? 422 : r.error.code === "PRECONDITION" ? 429 : 500);
  }
}
