import "server-only";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { appUrl } from "@/lib/app-url";
import { systemDb } from "@/server/db/client";
import { courses, organizations, outboundBlogs, outboundBookingTypes, outboundPages, outboundShops, outboundSites } from "@/server/db/schema";

/**
 * The agency's own web address. It shows what visitors may see and nothing else: no sign-in, no app, no other
 * business. Kept apart from the rest of the domain code, because src/proxy.ts loads it for every request.
 */

const W = outboundSites;
const nameOf = (url: string | undefined) => (url && URL.canParse(url) ? new URL(url).hostname : null);

/** The name somebody typed to get here, without a port or the dot that may end it. */
export const hostAsked = (h: Pick<Headers, "get">) => (h.get("host") ?? "").toLowerCase().replace(/:\d*$/, "").replace(/\.$/, "");

/**
 * Every name Squall itself answers to. None of them can become somebody's own address. VERCEL_PROJECT_PRODUCTION_URL
 * isn't asked here on purpose: once an agency's address is added to the project, Vercel puts that address in it.
 */
export function isSquallHost(host: string): boolean {
  const own = [nameOf(appUrl()), nameOf(process.env.BETTER_AUTH_URL), process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL];
  return host === "localhost" || /^[\d.]+$/.test(host) || host === "vercel.app" || host.endsWith(".vercel.app") || own.includes(host);
}

/**
 * Whether Squall's own address was set by hand. Without that, Vercel hands Squall the shortest address of the project,
 * so adding one for landing pages would move Squall itself, with every link and sign-in, to it.
 */
export const squallAddressIsSet = () => !process.env.VERCEL || process.env.APP_URL_SET === "1";

/** A page there: like Squall's own address, with the other name. */
export function urlOn(host: string): string {
  const u = new URL(appUrl());
  u.hostname = host;
  return u.origin;
}

/** A business's own address while it works, or null. */
export async function ownAddress(organizationId: string): Promise<string | null> {
  const [s] = await systemDb().select({ host: W.host }).from(W).where(and(eq(W.organizationId, organizationId), isNotNull(W.verifiedAt), isNull(W.problem)));
  return s && !isSquallHost(s.host) ? urlOn(s.host) : null;
}
/** Where a business's public pages are: its own address, or Squall's. */
export const publicBase = async (organizationId: string) => (await ownAddress(organizationId)) ?? appUrl();

export type OwnSite = { id: string; organizationId: string; host: string; home: string; homePageId: string | null; name: string; hasLogo: boolean; open: boolean };

/** The business behind an address, also before the first check, so a half finished one never shows the app. */
export async function siteAt(host: string): Promise<OwnSite | null> {
  const [f] = await systemDb().select({ s: W, org: organizations }).from(W).innerJoin(organizations, eq(organizations.id, W.organizationId)).where(eq(W.host, host));
  if (!f) return null;
  // The same rule as isLiveAgency in domain/outbound/gate.ts.
  const open = !f.org.deletedAt && !f.org.suspendedAt && f.org.industries.includes("agency") && f.org.billingStatus === "exempt";
  return { id: f.s.id, organizationId: f.s.organizationId, host, home: f.s.home, homePageId: f.s.homePageId, name: f.org.name, hasLogo: !!f.org.logoData, open };
}

const KEEP = 10_000;
const kept = new Map<string, { at: number; site: OwnSite | null }>();
/** The same, remembered for ten seconds. */
export async function siteAtSoon(host: string, now = Date.now()): Promise<OwnSite | null> {
  const had = kept.get(host);
  if (had && now - had.at < KEEP) return had.site;
  const site = await siteAt(host);
  // Anyone can make up names, so the list never grows large.
  if (kept.size > 200) kept.clear();
  kept.set(host, { at: now, site });
  return site;
}

const SLUG = /^[a-z0-9-]{1,80}$/;
const OF = {
  l: async (org: string, slug: string) => (await systemDb().select({ id: outboundPages.id }).from(outboundPages).where(and(eq(outboundPages.slug, slug), eq(outboundPages.organizationId, org), eq(outboundPages.live, true)))).length > 0,
  b: async (org: string, slug: string) => (await systemDb().select({ id: outboundBookingTypes.id }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.slug, slug), eq(outboundBookingTypes.organizationId, org)))).length > 0,
  shop: async (org: string, slug: string) => (await systemDb().select({ id: outboundShops.id }).from(outboundShops).where(and(eq(outboundShops.slug, slug), eq(outboundShops.organizationId, org)))).length > 0,
  blog: async (org: string, slug: string) => (await systemDb().select({ id: outboundBlogs.id }).from(outboundBlogs).where(and(eq(outboundBlogs.slug, slug), eq(outboundBlogs.organizationId, org)))).length > 0,
  learn: async (org: string, slug: string) => (await systemDb().select({ id: courses.id }).from(courses).where(and(eq(courses.slug, slug), eq(courses.organizationId, org)))).length > 0,
};
/** Pages that open only with a private link, and files that are public anyway. Each checks its own link. */
const PRIVATE = /^\/(order|learn\/c|b\/m|p\/proposal|p\/report|stop|go|file|api\/page-image|api\/form-file|api\/logo|api\/site)\/./;

async function front(site: OwnSite, what: string): Promise<string | null> {
  const db = systemDb();
  if (what === "shop") {
    const [s] = await db.select({ slug: outboundShops.slug }).from(outboundShops).where(eq(outboundShops.organizationId, site.organizationId));
    return s ? `/shop/${s.slug}` : null;
  }
  if (what === "blog") {
    const [b] = await db.select({ slug: outboundBlogs.slug }).from(outboundBlogs).where(eq(outboundBlogs.organizationId, site.organizationId));
    return b ? `/blog/${b.slug}` : null;
  }
  if (what !== "page" || !site.homePageId) return null;
  const [p] = await db.select({ slug: outboundPages.slug }).from(outboundPages).where(and(eq(outboundPages.id, site.homePageId), eq(outboundPages.organizationId, site.organizationId), eq(outboundPages.live, true)));
  return p ? `/l/${p.slug}` : null;
}

/** Which of Squall's pages an address on somebody's own site opens. Null means there's nothing there: whatever isn't named here stays closed. */
export async function routeOn(site: OwnSite, path: string): Promise<string | null> {
  if (/^\/api\/site\/[^/]+$/.test(path)) return path;
  if (!site.open) return null;
  if (path === "/") return front(site, site.home);
  if (path === "/robots.txt") return path;
  if (path === "/favicon.ico") return site.hasLogo ? `/api/logo/${site.organizationId}` : null;
  // Anything odd in an address (a dot that climbs, a hidden slash) isn't one of ours.
  if (/%|\\|\/\/|\/\.{1,2}(\/|$)/.test(path)) return null;
  if (PRIVATE.test(path)) return path;
  const [, first, second] = path.split("/");
  if (second === undefined) {
    if (!SLUG.test(first)) return null;
    // A landing page goes without the /l/. The shop and the blog can be found by just that word.
    if (await OF.l(site.organizationId, first)) return `/l/${first}`;
    return front(site, first === "shop" || first === "blog" ? first : "");
  }
  const mine = Object.hasOwn(OF, first) ? OF[first as keyof typeof OF] : null;
  return mine && SLUG.test(second) && (await mine(site.organizationId, second)) ? path : null;
}
