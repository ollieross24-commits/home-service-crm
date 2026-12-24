import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { outboundBookingTypes, outboundProspects, outboundSiteChecks } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { openWebsite, type SiteAnswer } from "@/server/integrations/site-fetch";
import { rateLimit } from "@/server/security/rate-limit";
import { readSignedId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { hostOf, lines, profileKind, readSite, siteAddress, tally } from "@/lib/site-check";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { notifyAboutProspect } from "../notifications";
import { assertAgency, getProspect, liveAgency, recordActivity, visitorCtx, type Prospect } from "./gate";

/**
 * Website reports: Squall opens the front page of a prospect's site once, notes what's worth fixing, and gives it a
 * page of its own to send them. Opening the site happens outside any transaction, because it can take seconds.
 */
const C = outboundSiteChecks;
export const reportUrl = (id: string) => `${appUrl()}/p/report/${signId("site-report", id)}`;

type Asked = { organizationId: string; prospectId: string; /** The town the page should mention. */ city: string | null; url: string; userId: string | null; loose?: boolean };

async function visit(url: string): Promise<SiteAnswer> {
  const own = (u: string): SiteAnswer | null => {
    const kind = profileKind(u);
    return kind ? { ok: false, why: `That's ${kind}, not a website of their own.` } : null;
  };
  const r = own(url) ?? (await openWebsite(url));
  return (r.ok && own(r.page.url)) || r;
}

/** Opens the site and saves what was found, also when it couldn't be opened. */
async function look({ organizationId, prospectId, city, url, userId, loose = false }: Asked) {
  const r = await visit(url);
  const result = r.ok ? readSite(r.page, city) : null;
  return withSystemTenant({ organizationId, userId }, async (tx) => {
    // They may have been deleted or merged while we were looking.
    const [p] = await tx.select({ id: outboundProspects.id, website: outboundProspects.website }).from(outboundProspects).where(and(eq(outboundProspects.id, prospectId), eq(outboundProspects.organizationId, organizationId)));
    if (!p) return null;
    const [row] = await tx.insert(C).values({ organizationId, prospectId: p.id, url: siteAddress(url) ?? url.slice(0, 300), result, problem: r.ok ? null : r.why, loose, createdBy: userId }).returning();
    if (!p.website && !loose) await tx.update(outboundProspects).set({ website: hostOf(url) }).where(eq(outboundProspects.id, p.id));
    const n = result ? tally(result.results) : null;
    await recordActivity(tx, { organizationId, userId }, p.id, { kind: "report", title: n ? `Website checked: ${n.good} of ${n.of} in place` : "Website couldn't be checked", detail: r.ok ? null : r.why });
    // The last ten are plenty, and only the newest failure matters. Links to older ones stop working. What visitors ask
    // for is counted apart, so nobody can push out a report that was sent to this prospect.
    await tx.execute(sql`
      delete from outbound_site_checks c where c.prospect_id = ${p.id} and c.loose = ${loose} and c.id <> ${row.id} and (c.result is null or c.id not in (
        select k.id from outbound_site_checks k where k.prospect_id = ${p.id} and k.loose = ${loose} and k.result is not null order by k.created_at desc limit 10))`);
    return row;
  });
}

const mayCheck = defineCommand({
  name: "outbound.checkSite",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), url: z.string().trim().max(300).default("") }),
  run: async ({ tx, actor }, { prospectId, url }) => {
    await assertAgency(tx, actor);
    const p = await getProspect(tx, actor, prospectId);
    const to = p.website || url;
    if (!to) throw invalid("Add their website first.");
    if (!siteAddress(to)) throw invalid("That isn't a website address. Write it like example.com.");
    return { p, to };
  },
});

/** Somebody here checks a prospect's site. */
export async function checkSite(actor: Actor, raw: Parameters<typeof mayCheck.orThrow>[1]) {
  const { p, to } = await mayCheck.orThrow(actor, raw);
  if (!(await rateLimit(`site-check:${actor.organizationId}`, 120, 3600))) throw precondition("That's a lot of websites in an hour. Try again later.");
  const row = await look({ organizationId: actor.organizationId, prospectId: p.id, city: p.city, url: to, userId: actor.userId });
  if (!row) throw notFound("Prospect");
  return { id: row.id, problem: row.problem };
}

/** A workflow wants a report on file. Uses the one from the last month if there is one. */
export async function reportFor(organizationId: string, prospectId: string): Promise<void> {
  const db = systemDb() as unknown as Tx;
  const [p] = await db.select().from(outboundProspects).where(and(eq(outboundProspects.id, prospectId), eq(outboundProspects.organizationId, organizationId)));
  if (!p?.website || !siteAddress(p.website) || (await freshReport(db, p))) return;
  if (await rateLimit(`site-check:flow:${organizationId}`, 600, 3600)) await look({ organizationId, prospectId: p.id, city: p.city, url: p.website, userId: null });
}

type Whose = Pick<Prospect, "id" | "organizationId" | "website">;
/** Their reports, newest first. One made for an address that has since been corrected isn't theirs any more. */
async function reportsOf(tx: Tx, organizationId: string, whose: Pick<Prospect, "id" | "website">[]) {
  if (!whose.length) return [];
  const site = new Map(whose.map((p) => [p.id, hostOf(p.website)]));
  const rows = await tx.select().from(C).where(and(eq(C.organizationId, organizationId), inArray(C.prospectId, whose.map((p) => p.id)), eq(C.loose, false))).orderBy(desc(C.createdAt));
  return rows.filter((r) => hostOf(r.url) === site.get(r.prospectId));
}

export async function freshReport(tx: Tx, p: Whose) {
  return (await reportsOf(tx, p.organizationId, [p])).find((r) => r.result && r.createdAt.getTime() > Date.now() - 30 * 86400_000) ?? null;
}
/** What {{website_report}} becomes. */
export async function reportLink(tx: Tx, p: Whose) {
  const r = (await reportsOf(tx, p.organizationId, [p])).find((x) => x.result);
  return r ? reportUrl(r.id) : null;
}

/** What to bring up on a call, for the people in the dialer. */
export async function reportPoints(tx: Tx, organizationId: string, whose: Pick<Prospect, "id" | "website">[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const r of await reportsOf(tx, organizationId, whose)) if (r.result && !out.has(r.prospectId)) out.set(r.prospectId, lines(r.result, false).slice(0, 3).map((x) => x.bad));
  return out;
}

/** The report on the prospect's own page: the last good one, and what went wrong if a later try failed. */
export async function prospectReport(tx: Tx, p: Whose) {
  const all = await reportsOf(tx, p.organizationId, [p]);
  const r = all.find((x) => x.result) ?? all[0];
  return r ? { link: r.result ? reportUrl(r.id) : null, result: r.result, problem: all[0].problem, opens: r.opens, openedAt: r.openedAt, createdAt: r.createdAt } : null;
}

/**
 * A visitor asked for a report on a landing page. The site is one they typed, so it's opened with limits: a few times an
 * hour for one website, whoever asks. Null when there's nothing to look at.
 *
 * They see the result, and may have typed somebody else's email address. So `city` has to be one they typed too, never
 * the one on record.
 */
export async function visitorReport(organizationId: string, p: Prospect, website: string, city: string | null): Promise<string | null> {
  const host = hostOf(website);
  if (!host || !(await rateLimit(`site-check:host:${host}`, 10, 3600)) || !(await rateLimit(`site-check:pages:${organizationId}`, 200, 3600))) return null;
  const row = await look({ organizationId, prospectId: p.id, city, url: website, userId: null, loose: hostOf(p.website) !== host });
  return row?.result ? `/p/report/${signId("site-report", row.id)}` : null;
}

// ---- What the prospect sees ----

async function open(token: string) {
  const id = readSignedId("site-report", token);
  if (!id) return null;
  const db = systemDb();
  const [r] = await db.select({ c: C, p: outboundProspects }).from(C).innerJoin(outboundProspects, eq(outboundProspects.id, C.prospectId)).where(eq(C.id, id));
  const org = r ? await liveAgency(db as unknown as Tx, r.c.organizationId) : null;
  return r && org ? { ...r, org } : null;
}

export async function publicReport(token: string) {
  const f = await open(token);
  if (!f?.c.result) return null;
  const { c, org } = f;
  // Straight to a booking page when there's one open. The oldest is the one they set up first, usually the intro call.
  const [book] = await systemDb().select({ slug: outboundBookingTypes.slug, name: outboundBookingTypes.name }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true))).orderBy(outboundBookingTypes.createdAt).limit(1);
  return {
    host: hostOf(c.url) ?? "", result: c.result, at: c.createdAt, book: book ?? null,
    org: { name: org.name, phone: org.phone, timezone: org.timezone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl, color: org.branding?.primaryColor ?? null },
  };
}

/** Their browser showed it for a few seconds. The first time is worth a call, so whoever owns them hears about it. */
export async function reportOpened(token: string) {
  const f = await open(token);
  if (!f?.c.result) return;
  const { c, p, org } = f;
  const first = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const [r] = await tx.update(C).set({ openedAt: new Date() }).where(and(eq(C.id, c.id), sql`${C.openedAt} is null`)).returning({ id: C.id });
    await tx.update(C).set({ opens: sql`${C.opens} + 1` }).where(eq(C.id, c.id));
    if (!r || c.loose) return false;
    await recordActivity(tx, { organizationId: org.id, userId: null }, p.id, { kind: "report", title: "Opened their website report" });
    await visitorCtx(tx, org.id).emit({ type: "outbound.report_opened", entityType: "outbound_prospect", entityId: p.id, payload: { checkId: c.id } });
    return true;
  });
  if (!first) return;
  scheduleEventProcessing();
  const who = p.ownerId ?? c.createdBy;
  if (who) await notifyAboutProspect(org.id, p.id, who, "leads.edit", { type: "outbound.report", title: `${p.company} is reading their website report`, body: "Call while it's on their screen.", link: `/outbound/prospects/${p.id}` }).catch((e) => console.error(e));
}
