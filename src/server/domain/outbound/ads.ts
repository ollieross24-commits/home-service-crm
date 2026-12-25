import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { organizations, outboundAdClicks, outboundAdResults, outboundAdSetups, outboundDeals, outboundOrders, outboundPages } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { sendToMeta } from "@/server/integrations/meta";
import { decrypt, encrypt } from "@/server/security/crypto";
import { userAgent } from "@/server/security/rate-limit";
import { longId, readSignedId, signId } from "@/server/security/signed";
import { CLICK_DAYS, FIRST_GOALS, GOALS, SITE_NAME, googleRows, metaEvents, siteOf, type AdClick, type AdSite, type Goal, type GoalSetup } from "@/lib/ad-clicks";
import { appUrl } from "@/lib/app-url";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, precondition } from "../_core/errors";
import { agencyQuery, assertAgency, assertSeesAll, liveAgency, maySetUpForAll, recordActivity } from "./gate";

/**
 * Which ad clicks turned into something. A click is only written down for somebody who leaves their details, and each
 * result goes back as "this click became a client, worth this much". Google picks up a file on its own schedule. Meta
 * takes them one by one, once a business connects it. Setting either up needs the right to export, and to see everybody's
 * prospects, because the file holds what all of them were worth.
 */
const C = outboundAdClicks;
const R = outboundAdResults;
const S = outboundAdSetups;
type Setup = typeof S.$inferSelect;

const DAY = 86_400_000;
/** Meta refuses a whole batch when one result in it is more than seven days old. */
const META_DAYS = 6.5;

// ---- Keeping track ----

/** The ad somebody came from, written down as they leave their details. `on` is the page they did that on. */
export async function keepAdClick(tx: Tx, prospect: { id: string; organizationId: string }, click: AdClick, on: { page?: string | null; /** The page's own Meta pixel already said so. */ pixel?: boolean } = {}) {
  const org = prospect.organizationId;
  const site = siteOf(click.kind);
  const [had] = await tx.select({ id: C.id }).from(C).where(and(eq(C.organizationId, org), eq(C.prospectId, prospect.id), eq(C.kind, click.kind), eq(C.clickId, click.id))).limit(1);
  if (had) return;
  const agent = site === "meta" ? ((await userAgent().catch(() => null)) ?? "").slice(0, 400) || null : null;
  // A phone's clock can run ahead, and a click always comes before what it led to.
  const [c] = await tx.insert(C).values({ organizationId: org, prospectId: prospect.id, kind: click.kind, clickId: click.id, clickedAt: new Date(Math.min(click.at, Date.now() - 60_000)), page: on.page ?? null, agent }).returning();
  const now = new Date();
  await tx.insert(R).values({ organizationId: org, prospectId: prospect.id, adClickId: c.id, site, goal: "lead", ref: c.id, happenedAt: now, sentAt: site === "meta" && on.pixel ? now : null }).onConflictDoNothing();
  await recordActivity(tx, { organizationId: org, userId: null }, prospect.id, { kind: "click", title: `Came from ${SITE_NAME[site]}` });
}

/**
 * What a deal or an order is worth to somebody who pays for ads: before tax, and a year of a monthly price if they say
 * so. `undefined` for a payment they were asked for: that's mostly for a deal, which counts by itself.
 */
async function worth(tx: Tx, org: string, goal: Goal, ref: string): Promise<number | null | undefined> {
  if (goal === "won") {
    const [d] = await tx.select({ once: outboundDeals.setupFeeCents, monthly: outboundDeals.monthlyCents }).from(outboundDeals).where(and(eq(outboundDeals.id, ref), eq(outboundDeals.organizationId, org)));
    const [s] = await tx.select({ months: S.months }).from(S).where(eq(S.organizationId, org));
    return d ? cap(d.once + d.monthly * (s?.months ?? 12)) : null;
  }
  if (goal === "bought") {
    const [o] = await tx.select({ total: outboundOrders.totalCents, tax: outboundOrders.taxCents, asked: outboundOrders.requestId }).from(outboundOrders).where(and(eq(outboundOrders.id, ref), eq(outboundOrders.organizationId, org)));
    return !o || o.asked ? undefined : cap(o.total - o.tax);
  }
  return null;
}
const cap = (n: number) => Math.min(Math.max(0, n), 2_000_000_000);

/** Something happened to a prospect. If they tapped an ad in the 90 days before, that ad gets it. Says whether one did. */
export async function noteAdResult(organizationId: string, prospectId: string, goal: Exclude<Goal, "lead">, ref: string, at: Date): Promise<boolean> {
  return withSystemTenant({ organizationId, userId: null }, async (tx) => {
    if (!(await liveAgency(tx, organizationId))) return false;
    const clicks = await tx.select().from(C).where(and(eq(C.organizationId, organizationId), eq(C.prospectId, prospectId), sql`${C.clickedAt} <= ${at.toISOString()}`, gte(C.clickedAt, new Date(at.getTime() - CLICK_DAYS * DAY)))).orderBy(desc(C.clickedAt));
    // Google and Meta each hear about their own last click. Neither knows about the other's.
    const last = (["google", "meta"] as const).flatMap((site) => clicks.find((c) => siteOf(c.kind) === site) ?? []);
    if (!last.length) return false;
    const valueCents = await worth(tx, organizationId, goal, ref);
    if (valueCents === undefined) return false;
    await tx.insert(R).values(last.map((c) => ({ organizationId, prospectId, adClickId: c.id, site: siteOf(c.kind), goal, ref, valueCents, happenedAt: at }))).onConflictDoNothing();
    return true;
  });
}

// ---- Google's file ----

const purpose = (v: number) => `ads-file:${v}`;
export const ADS_USER = "squall";
export const googleFile = () => `${appUrl()}/api/ad-results/google.csv`;

/** The file behind Google's own login, or null when that isn't right. */
export async function adsFile(user: string, password: string, now = new Date()): Promise<string[][] | null> {
  if (user !== ADS_USER) return null;
  const db = systemDb() as unknown as Tx;
  // Whose it is stands in the password. It only counts once the signature fits the number it has now.
  const org = longId(password.split(".")[0]);
  const [s] = org ? await db.select().from(S).where(eq(S.organizationId, org)) : [];
  if (!s || readSignedId(purpose(s.keyVersion), password) !== s.organizationId || !(await liveAgency(db, s.organizationId))) return null;
  await db.update(S).set({ lastAt: now }).where(eq(S.id, s.id));
  return googleResults(db, s, now);
}

async function googleResults(tx: Tx, s: Setup, now: Date) {
  const on = GOALS.filter((g) => s.goals[g]?.on);
  const rows = on.length
    ? await tx
        .select({ r: R, c: C, currency: organizations.currency })
        .from(R)
        .innerJoin(C, eq(C.id, R.adClickId))
        .innerJoin(organizations, eq(organizations.id, R.organizationId))
        .where(and(eq(R.organizationId, s.organizationId), eq(R.site, "google"), inArray(R.goal, on), gte(C.clickedAt, new Date(now.getTime() - CLICK_DAYS * DAY))))
        .orderBy(asc(R.happenedAt))
        .limit(50_000)
    : [];
  return googleRows(rows.map(({ r, c, currency }) => ({ kind: c.kind, clickId: c.clickId, name: s.goals[r.goal].name, at: r.happenedAt, valueCents: r.valueCents, currency, id: r.id })));
}

// ---- Setting it up ----

const name = z.string().trim().min(2, "Give it the same name as in Google").max(100).regex(/^[^\u0000-\u001f"=+@<>-][^\u0000-\u001f"<>]*$/, "Use letters and numbers");
const goalsInput = z.object(Object.fromEntries(GOALS.map((g) => [g, z.object({ on: z.boolean(), name })])) as Record<Goal, z.ZodObject<{ on: z.ZodBoolean; name: typeof name }>>);

async function setupRow(tx: Tx, organizationId: string): Promise<Setup> {
  await tx.insert(S).values({ organizationId, goals: FIRST_GOALS }).onConflictDoNothing();
  return (await tx.select().from(S).where(eq(S.organizationId, organizationId)).for("update"))[0];
}

export const saveAdGoals = defineCommand({
  name: "outbound.saveAdGoals",
  permission: "leads.export",
  input: z.object({ goals: goalsInput, months: z.coerce.number().int().min(1, "At least 1 month").max(60, "60 months at most") }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    assertSeesAll(actor);
    const names = GOALS.filter((g) => v.goals[g].on).map((g) => v.goals[g].name.toLowerCase());
    if (new Set(names).size < names.length) throw invalid("Give each one its own name, so Google can tell them apart.");
    const s = await setupRow(tx, actor.organizationId);
    await tx.update(S).set({ goals: v.goals as GoalSetup, months: v.months }).where(eq(S.id, s.id));
  },
});

/** The address and password for the file. `fresh` makes a new password, and the old one stops working. */
export const adsPassword = defineCommand({
  name: "outbound.adsPassword",
  permission: "leads.export",
  input: z.object({ fresh: z.boolean().default(false) }),
  run: async ({ tx, actor }, { fresh }) => {
    await assertAgency(tx, actor);
    assertSeesAll(actor);
    const s = await setupRow(tx, actor.organizationId);
    const v = fresh ? s.keyVersion + 1 : s.keyVersion;
    if (fresh) await tx.update(S).set({ keyVersion: v, lastAt: null }).where(eq(S.id, s.id));
    return { url: googleFile(), user: ADS_USER, password: signId(purpose(v), actor.organizationId) };
  },
});

export const connectMeta = defineCommand({
  name: "outbound.connectMeta",
  permission: "leads.export",
  input: z.object({ dataset: z.string().trim().regex(/^\d{6,20}$/, "It's a long number"), token: z.string().trim().max(1000).regex(/^[A-Za-z0-9_-]*$/, "Paste the whole token, without spaces").default("") }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    assertSeesAll(actor);
    const s = await setupRow(tx, actor.organizationId);
    // A token belongs to its dataset, so another dataset needs its own.
    if (v.token.length < 40 && (v.token || !s.secret || s.dataset !== v.dataset)) throw invalid("Paste the access token from Events Manager.", { token: ["It's a long line of letters and numbers"] });
    await tx.update(S).set({ dataset: v.dataset, ...(v.token ? { secret: encrypt(v.token) } : {}), problem: null, checkedAt: null }).where(eq(S.id, s.id));
  },
});

export const disconnectMeta = defineCommand({
  name: "outbound.disconnectMeta",
  permission: "leads.export",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    await assertAgency(tx, actor);
    assertSeesAll(actor);
    await tx.update(S).set({ dataset: null, secret: null, problem: null, checkedAt: null }).where(eq(S.organizationId, actor.organizationId));
  },
});

/** One made-up result that only shows on Meta's own test screen. */
export async function testMeta(actor: Actor, code: string) {
  assertSeesAll(actor);
  const s = await agencyQuery(actor, "leads.export", async (tx) => (await tx.select().from(S).where(eq(S.organizationId, actor.organizationId)))[0]);
  if (!s?.dataset || !s.secret) throw precondition("Connect Meta first.");
  if (!/^TEST\d{1,12}$/i.test(code.trim())) throw invalid("Copy the code from the Test events tab in Events Manager.", { code: ["It looks like TEST12345"] });
  const at = new Date();
  const events = metaEvents([{ id: randomUUID(), goal: "lead", at, clickId: "SquallTestClick", clickedAt: new Date(at.getTime() - 60_000), page: appUrl(), agent: "Mozilla/5.0 (Squall test)", valueCents: null, currency: actor.currency }]);
  const r = await sendToMeta(s.dataset, decrypt(s.secret), events, code.trim().toUpperCase());
  if (!r.ok) throw precondition(r.why);
}

export type AdCounts = Record<Goal, { n: number; cents: number }>;
export const adResults = (actor: Actor, days: number) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const [s] = await tx.select().from(S).where(eq(S.organizationId, org));
    const rows = await tx.select({ site: R.site, goal: R.goal, n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${R.valueCents}), 0)::float8` }).from(R).where(and(eq(R.organizationId, org), gte(R.happenedAt, new Date(Date.now() - days * DAY)))).groupBy(R.site, R.goal);
    const of = (site: AdSite) => Object.fromEntries(GOALS.map((g) => { const x = rows.find((r) => r.site === site && r.goal === g); return [g, { n: x?.n ?? 0, cents: x?.cents ?? 0 }]; })) as AdCounts;
    const [pixels] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundPages).where(and(eq(outboundPages.organizationId, org), eq(outboundPages.live, true), isNotNull(outboundPages.pixelId)));
    return {
      google: of("google"), meta: of("meta"),
      goals: s?.goals ?? FIRST_GOALS, months: s?.months ?? 12, lastAt: s?.lastAt ?? null,
      // Which dataset is only for whoever may change it. The token never leaves the server.
      connected: !!s?.secret, dataset: maySetUpForAll(actor) ? (s?.dataset ?? null) : null, problem: s?.problem ?? null,
      pixels: pixels.n > 0,
    };
  });

// ---- Meta ----

/** Sends what happened since the last time. Whatever Meta doesn't take is tried again an hour later, for a week. */
export async function sendAdResults(now = new Date()): Promise<number> {
  const db = systemDb();
  const due = await db.select().from(S).where(and(isNotNull(S.secret), isNotNull(S.dataset), or(isNull(S.problem), isNull(S.checkedAt), lt(S.checkedAt, new Date(now.getTime() - 3600_000))))).orderBy(sql`${S.checkedAt} nulls first`).limit(20);
  const stopAt = Date.now() + 10_000;
  let sent = 0;
  for (const s of due) {
    if (Date.now() > stopAt) break;
    try {
      sent += await sendFor(s, now);
    } catch (e) {
      console.error("ad results", e);
    }
  }
  return sent;
}

async function sendFor(s: Setup, now: Date): Promise<number> {
  const org = s.organizationId;
  const on = GOALS.filter((g) => s.goals[g]?.on);
  if (!on.length) return 0;
  const db = systemDb();
  // Read first: a token that doesn't open any more mustn't leave results marked as sent.
  let token: string;
  try {
    token = decrypt(s.secret!);
  } catch {
    await db.update(S).set({ problem: "Squall can't read the access token any more. Paste it again.", checkedAt: now }).where(eq(S.id, s.id));
    return 0;
  }
  // Marked before they go, so two timers at once don't both send them.
  const rows = await withSystemTenant({ organizationId: org, userId: null }, async (tx) => {
    const o = await liveAgency(tx, org);
    if (!o) return [];
    const found = await tx
      .select({ r: R, c: C })
      .from(R)
      .innerJoin(C, eq(C.id, R.adClickId))
      .where(and(eq(R.organizationId, org), eq(R.site, "meta"), isNull(R.sentAt), inArray(R.goal, on), isNotNull(C.agent), gte(R.happenedAt, new Date(now.getTime() - META_DAYS * DAY))))
      .orderBy(asc(R.happenedAt))
      .limit(100)
      .for("update", { of: R, skipLocked: true });
    if (found.length) await tx.update(R).set({ sentAt: now }).where(inArray(R.id, found.map((x) => x.r.id)));
    return found.map(({ r, c }) => ({ id: r.id, goal: r.goal, at: r.happenedAt, clickId: c.clickId, clickedAt: c.clickedAt, page: c.page, agent: c.agent, valueCents: r.valueCents, currency: o.currency }));
  });
  if (!rows.length) return 0;
  const r = await sendToMeta(s.dataset!, token, metaEvents(rows)).catch(() => ({ ok: false as const, why: "That didn't go through. Squall tries again in an hour." }));
  if (!r.ok) await db.update(R).set({ sentAt: null }).where(and(eq(R.organizationId, org), inArray(R.id, rows.map((x) => x.id))));
  // Only if it's still the same connection: somebody may have pasted a new token meanwhile.
  await db.update(S).set({ problem: r.ok ? null : r.why, checkedAt: now }).where(and(eq(S.id, s.id), eq(S.secret, s.secret!)));
  return r.ok ? rows.length : 0;
}

/** A click nobody can report on any more is thrown out. How many clients it brought stays. */
export const clearAdClicks = (now = new Date()) => systemDb().delete(C).where(lt(C.clickedAt, new Date(now.getTime() - (CLICK_DAYS + 7) * DAY))).returning({ id: C.id }).then((r) => r.length);
