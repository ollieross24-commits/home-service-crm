import { NextResponse, type NextRequest } from "next/server";
import { AFFILIATE_COOKIE } from "@/lib/affiliates";
import { followAffiliate } from "@/server/domain/affiliates";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

/**
 * An affiliate's link: /a/{code}, or /a/{code}/join/{plan} for one page in particular. It remembers whose link it was
 * and goes on to the page. It only ever leads to the agency's own pages.
 */
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slackbot|whatsapp|curl|python|wget|monitor/i;
const PRIVATE = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex" };

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const [code = "", ...rest] = (await params).path;
  const person = !BOT.test(req.headers.get("user-agent") ?? "bot");
  // One visit per person per hour, so refreshing doesn't add up.
  const count = person && code.length <= 40 && (await rateLimit(`via:${(await clientIp()) ?? "none"}:${code}`, 1, 3600));
  const f = await followAffiliate(code.toLowerCase(), rest.slice(0, 2), count);
  if (!f) return new NextResponse("This link doesn't work any more.", { status: 404, headers: PRIVATE });
  const res = new NextResponse(null, { status: 302, headers: { ...PRIVATE, Location: f.to } });
  if (f.remember) res.cookies.set(AFFILIATE_COOKIE, f.remember.code, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: f.remember.days * 86400 });
  return res;
}
