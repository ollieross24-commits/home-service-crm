import { SEND_LIMIT } from "@/lib/file-requests";
import { toResult } from "@/server/domain/_core/command";
import { takeFormFile } from "@/server/domain/outbound/pages";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

const no = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** A file on its way in with a form. Anyone can call this, so it's limited per visitor, per form and per business. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug.slice(0, 80);
  const ip = (await clientIp()) ?? "none";
  // The day's limit keeps one visitor from using up what the whole business takes in a day.
  if (!(await rateLimit(`form-file:${ip}`, 40, 3600)) || !(await rateLimit(`form-file:day:${ip}`, 80, 86400)) || !(await rateLimit(`form-file:all:${slug}`, 200, 3600))) return no("That's a lot of files at once. Try again later.", 429);
  const length = Number(req.headers.get("content-length"));
  if (!(length > 0)) return no("Try again.", 411);
  if (length > SEND_LIMIT + 20_000) return no("It's over 4 MB.", 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return no("Try again.", 400);
  try {
    return Response.json({ token: await takeFormFile(slug, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const r = toResult(e);
    if (r.ok) return no("Try again.", 500);
    if (r.error.code === "NOT_FOUND") return no("This form was closed or changed. Reload the page.", 404);
    return no(r.error.message, r.error.code === "VALIDATION" ? 422 : r.error.code === "PRECONDITION" ? 429 : 500);
  }
}
