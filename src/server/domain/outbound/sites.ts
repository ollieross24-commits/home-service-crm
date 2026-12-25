import "server-only";
import { z } from "zod";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { organizations, outboundPages, outboundSites } from "@/server/db/schema";
import { systemDb } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { cleanHost, type Home } from "@/lib/own-address";
import { isSquallHost, squallAddressIsSet, urlOn } from "@/server/own-address";
import { REAL, get, reason, type Deps } from "@/server/integrations/site-fetch";
import { signId } from "@/server/security/signed";
import { rateLimit } from "@/server/security/rate-limit";
import { notifyMembersWithPermission } from "../notifications";
import { can, type Actor } from "../_core/actor";
import { defineCommand } from "../_core/command";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { agencyQuery, assertAgency, isLiveAgency } from "./gate";

/**
 * The agency's own web address for its public pages. Adding it to Vercel and to the domain's records happens by hand,
 * outside Squall. Here it's written down, checked, and used in links once it really leads here.
 * What such an address shows is in server/own-address.ts.
 */

const W = outboundSites;
/** What Squall answers at the address, so the check knows it reached this Squall and not some other website. */
export const siteProof = (id: string) => signId("site", id);

export type SiteState = { host: string; home: Home; homePageId: string; connected: boolean; checked: boolean; problem: string | null };
export type YourAddress = { site: SiteState | null; /** The address links use now. */ base: string; squall: string; canChange: boolean; /** Vercel would move Squall itself to the new address. */ squallMoves: boolean };

export const yourAddress = (actor: Actor): Promise<YourAddress> =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [s] = await tx.select().from(W).where(eq(W.organizationId, actor.organizationId));
    const connected = !!s?.verifiedAt && !s.problem;
    return {
      site: s ? { host: s.host, home: s.home as Home, homePageId: s.homePageId ?? "", connected, checked: !!s.verifiedAt, problem: s.problem } : null,
      base: connected ? urlOn(s.host) : appUrl(),
      squall: appUrl(),
      canChange: can(actor, "settings.manage"),
      squallMoves: !squallAddressIsSet(),
    };
  });

export const saveSite = defineCommand({
  name: "outbound.saveSite",
  permission: "settings.manage",
  input: z.object({ host: z.string().trim().max(300), home: z.enum(["nothing", "page", "shop", "blog"]).default("nothing"), homePageId: z.union([z.uuid(), z.literal("")]).default("") }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const host = cleanHost(v.host);
    if (!host) throw invalid("Write it like go.yourbusiness.com", { host: ["Write it like go.yourbusiness.com"] });
    if (isSquallHost(host)) throw invalid("That's Squall's own address. Pick one of yours.", { host: ["That's Squall's own address"] });
    if (!squallAddressIsSet()) throw precondition("Set APP_URL in Vercel first. Without it, Squall itself would move to your new address.");
    const homePageId = v.home === "page" && v.homePageId ? v.homePageId : null;
    if (v.home === "page" && !homePageId) throw invalid("Pick the page it opens");
    if (homePageId) {
      const [p] = await tx.select({ kind: outboundPages.kind }).from(outboundPages).where(and(eq(outboundPages.id, homePageId), eq(outboundPages.organizationId, actor.organizationId)));
      if (!p || p.kind !== "page") throw notFound("Page");
    }
    const [other] = await systemDb().select({ org: W.organizationId }).from(W).where(eq(W.host, host));
    if (other && other.org !== actor.organizationId) throw conflict("That address is already in use.");
    const [had] = await tx.select({ id: W.id, host: W.host }).from(W).where(eq(W.organizationId, actor.organizationId));
    if (had) {
      // A new name has to prove itself again.
      await tx.update(W).set({ host, home: v.home, homePageId, ...(had.host === host ? {} : { verifiedAt: null, problem: null }) }).where(eq(W.id, had.id));
      return { id: had.id };
    }
    const [r] = await tx.insert(W).values({ organizationId: actor.organizationId, host, home: v.home, homePageId }).returning({ id: W.id });
    return r;
  },
});

export const removeSite = defineCommand({
  name: "outbound.removeSite",
  permission: "settings.manage",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    await assertAgency(tx, actor);
    await tx.delete(W).where(eq(W.organizationId, actor.organizationId));
  },
});

const siteToCheck = defineCommand({
  name: "outbound.checkAddress",
  permission: "settings.manage",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    await assertAgency(tx, actor);
    const [s] = await tx.select({ id: W.id, host: W.host }).from(W).where(eq(W.organizationId, actor.organizationId));
    if (!s) throw notFound("Address");
    return s;
  },
});

/** Opens the address the way a visitor would. Null means it leads here. */
export async function whatIsWrong(s: { id: string; host: string }, deps: Deps = REAL): Promise<string | null> {
  if (isSquallHost(s.host)) return "Squall itself uses this address now. Set APP_URL in Vercel to Squall's own address, then deploy again.";
  try {
    const r = await get(`${urlOn(s.host)}/api/site/${s.id}`, deps, AbortSignal.timeout(12_000), { agent: "SquallAddressCheck", accept: "text/plain", most: 500 });
    if (r.status === 200 && r.body.trim() === siteProof(s.id)) return null;
    if (r.location && r.status >= 300 && r.status < 400) {
      const to = URL.canParse(r.location, urlOn(s.host)) ? new URL(r.location, urlOn(s.host)).hostname : "";
      return to && to !== s.host ? `It sends people on to ${to}. In Vercel, set this address to open the site and not to redirect.` : "It keeps sending people around instead of opening. Look at the redirects where your domain is managed.";
    }
    return "It opens, but it doesn't lead to Squall. Check that you added it to the Squall project in Vercel, and that the record is copied exactly.";
  } catch (e) {
    const why = reason(e);
    if (why.startsWith("No website")) return "Nothing answers there. A new record often works within an hour, but it can take a day.";
    if (why.startsWith("Its security")) return "It has no working certificate yet. Vercel makes one by itself once the record is right. Try again in a few minutes.";
    return why;
  }
}

/** Only for the name that was checked, because it can be changed while the check runs. */
const note = (s: { id: string; host: string }, problem: string | null) =>
  systemDb().update(W).set(problem ? { problem } : { problem: null, verifiedAt: new Date() }).where(and(eq(W.id, s.id), eq(W.host, s.host)));

export async function checkAddress(actor: Actor, deps: Deps = REAL): Promise<{ problem: string | null }> {
  const s = await siteToCheck.orThrow(actor, {});
  if (!(await rateLimit(`own-address:${actor.organizationId}`, 30, 3600))) throw precondition("That's a lot of checks. Try again in an hour.");
  const problem = await whatIsWrong(s, deps);
  await note(s, problem);
  return { problem };
}

/** Once a day: an address that stopped working is no longer used in links, and somebody hears about it once. */
export async function recheckSites(deps: Deps = REAL): Promise<{ checked: number; broken: number }> {
  const rows = await systemDb().select({ s: W, org: organizations }).from(W).innerJoin(organizations, eq(organizations.id, W.organizationId)).where(isNotNull(W.verifiedAt)).orderBy(sql`random()`).limit(20);
  let broken = 0;
  for (const { s, org } of rows.filter((r) => isLiveAgency(r.org))) {
    // One bad moment isn't a broken address.
    const problem = (await whatIsWrong(s, deps)) && (await whatIsWrong(s, deps));
    await note(s, problem);
    if (!problem) continue;
    broken++;
    if (!s.problem) await notifyMembersWithPermission(org.id, "settings.manage", { type: "outbound.site", title: `${s.host} stopped working`, body: `${problem} Until it's back, links use Squall's address.`, link: "/outbound/pages" });
  }
  return { checked: rows.length, broken };
}
