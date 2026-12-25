import { NextResponse, type NextRequest } from "next/server";
import { escapeHtml } from "@/lib/html";
import { hostAsked, isSquallHost, routeOn, siteAtSoon, type OwnSite } from "@/server/own-address";

/**
 * Only for web addresses that an agency connected to its public pages: they show those pages and nothing else.
 * Squall's own address isn't touched. It's left out below as far as it's known beforehand, and in the first lines
 * for the rest. Everything keeps checking who's asking by itself; this isn't what guards the app.
 */
export async function proxy(req: NextRequest) {
  const host = hostAsked(req.headers);
  if (isSquallHost(host)) return NextResponse.next();
  let site: OwnSite | null;
  let to: string | null = null;
  try {
    site = await siteAtSoon(host);
    if (!site) return NextResponse.next();
    to = await routeOn(site, req.nextUrl.pathname);
  } catch (e) {
    // Without the database nobody can tell whose address this is, so nothing opens.
    console.error(e);
    return page(503, "This page can't open right now", "Try again in a few minutes.", null);
  }
  if (!to) return page(404, "This page isn't here", "The link may be mistyped, or it may have been taken down.", site.open ? site : null);
  const url = req.nextUrl.clone();
  url.pathname = to;
  const res = to === req.nextUrl.pathname ? NextResponse.next() : NextResponse.rewrite(url);
  // Squall may promise https for everything under its own address, but not for the rest of somebody else's domain.
  res.headers.set("Strict-Transport-Security", "max-age=63072000");
  return res;
}

/** Squall's own "not found" page talks about Squall. Somebody's customers get one that doesn't. */
function page(status: number, title: string, words: string, site: OwnSite | null) {
  const back = site && site.home !== "nothing" ? `<p><a href="/">Go to ${escapeHtml(site.name)}</a></p>` : "";
  const html = `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${title}</title><style>body{margin:0;min-height:100dvh;display:grid;align-content:center;padding:2rem 1.5rem;box-sizing:border-box;font:17px/1.55 system-ui,sans-serif}main{width:100%;max-width:34rem;margin:auto}h1{font-size:1.75rem;line-height:1.2;margin:0 0 .75rem}p{margin:0 0 1.25rem}a{color:inherit;font-weight:600;text-underline-offset:.2em}</style></head><body><main><h1>${title}</h1><p>${words}</p>${back}</main></body></html>`;
  return new NextResponse(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'", "strict-transport-security": "max-age=63072000" } });
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/).*)",
      missing: [
        { type: "host", value: "(?:.*\\.)?vercel\\.app" },
        { type: "host", value: "localhost" },
      ],
    },
  ],
};
