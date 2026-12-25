import { NextResponse, type NextRequest } from "next/server";
import { followEmailLink, followTriggerLink, markOpened } from "@/server/domain/outbound/messages";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { longId } from "@/server/security/signed";

/**
 * Taps and opens from messages to prospects:
 *   /go/o/<message>        the invisible picture in an email
 *   /go/m/<message>/<n>    the nth address in that email
 *   /go/<code>?m=<message> a trigger link
 * People are only ever sent to an address someone at the business saved or wrote.
 */
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slackbot|whatsapp|curl|python|wget|monitor/i;
const PRIVATE = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const person = !BOT.test(req.headers.get("user-agent") ?? "bot");
  // Over the limit the link still works, it just isn't counted.
  const count = person && (await rateLimit(`go:${(await clientIp()) ?? "none"}`, 60, 60));
  if (path[0] === "o") {
    const id = longId(path[1] ?? "");
    if (id && count) await markOpened(id).catch(() => {});
    return new NextResponse(GIF, { headers: { ...PRIVATE, "Content-Type": "image/gif" } });
  }
  let to: string | null = null;
  if (path[0] === "m") {
    const id = longId(path[1] ?? "");
    const n = Number(path[2]);
    if (id && Number.isInteger(n) && n >= 0) to = await followEmailLink(id, n, count);
  } else if (path.length === 1 && path[0].length <= 20) to = await followTriggerLink(path[0], longId(req.nextUrl.searchParams.get("m") ?? ""), count);
  if (!to) return new NextResponse("This link doesn't work any more.", { status: 404, headers: PRIVATE });
  return NextResponse.redirect(to, { status: 302, headers: PRIVATE });
}
