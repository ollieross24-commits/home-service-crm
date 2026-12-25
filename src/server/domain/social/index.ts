import "server-only";
import { TZDate } from "@date-fns/tz";
import { addWeeks } from "date-fns";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { files, jobs, socialPosts, socialSettings, trackingLinks, user } from "@/server/db/schema";
import { getConnection, removeConnection, saveConnection } from "@/server/integrations/credentials";
import { sendToHook } from "@/server/integrations/social-hook";
import { rateLimit } from "@/server/security/rate-limit";
import { isServiceBusiness } from "@/lib/industries";
import { shiftIsoDay } from "@/lib/dates";
import { localInputToIso } from "@/lib/tz-input";
import { BODY_MAX, captionFor, hookService, isNetwork, MAX_PICTURES, namesOf, NETWORK_KEYS, network, notesFor, REPEATS, STARTERS, type LinkKind, type Network, type Posted, type Versions } from "@/lib/social";
import { defineCommand, query } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { forbidden, invalid, notFound, precondition } from "../_core/errors";
import { webUrl } from "../_core/schemas";
import { newCode, trackingUrl } from "../marketing/tracking";
import { SOCIAL } from "./pictures";

const P = socialPosts;
const S = socialSettings;
export type SocialPost = typeof P.$inferSelect;
export type SocialSettings = { networks: Network[]; pages: Partial<Record<Network, string>>; links: Partial<Record<Network, string>> };
/** The business's own Make or Zapier webhook. The address works like a password, so it's kept encrypted. */
export type HookMeta = { service: "Make" | "Zapier"; networks: Network[]; at: string };

const POSTS_CAP = 3000;
const netList = z.array(z.enum(NETWORK_KEYS)).max(NETWORK_KEYS.length).transform((v) => NETWORK_KEYS.filter((k) => v.includes(k)));
const when = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a day and a time").or(z.literal(""));

// ---- Shared ----

export async function settingsIn(tx: Tx, organizationId: string): Promise<SocialSettings> {
  const [s] = await tx.select({ networks: S.networks, pages: S.pages, links: S.links }).from(S).where(eq(S.organizationId, organizationId));
  return s ?? { networks: [], pages: {}, links: {} };
}

/** The address that goes with a post on one network. Links to the quote form count who came from where. */
export const linkOn = (p: { linkKind: LinkKind; link: string | null }, links: SocialSettings["links"], n: Network) =>
  p.linkKind === "own" ? p.link : p.linkKind === "quote" && links[n] ? trackingUrl(links[n]) : null;

/** Makes sure each network has its own counted link to the quote form. */
async function countedLinks(tx: Tx, organizationId: string, networks: Network[]) {
  await tx.insert(S).values({ organizationId }).onConflictDoNothing();
  const [s] = await tx.select({ links: S.links }).from(S).where(eq(S.organizationId, organizationId)).for("update");
  const missing = networks.filter((n) => !s.links[n]);
  if (!missing.length) return s.links;
  const links = { ...s.links };
  for (const n of missing) {
    const [l] = await tx.insert(trackingLinks).values({ organizationId, name: `${network(n).name} posts`, target: `social:${n}`, code: newCode() }).returning({ code: trackingLinks.code });
    links[n] = l.code;
  }
  await tx.update(S).set({ links }).where(eq(S.organizationId, organizationId));
  return links;
}

async function lockPost(tx: Tx, organizationId: string, id: string) {
  const [p] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Post");
  return p;
}

const mayAuto = (actor: Actor) => {
  if (!can(actor, "marketing.send")) throw forbidden("Only someone who can send campaigns can change a post that goes out by itself.");
};

async function room(tx: Tx, organizationId: string, adding: number) {
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(P).where(eq(P.organizationId, organizationId));
  if (n + adding > POSTS_CAP) throw precondition(`You have ${POSTS_CAP.toLocaleString("en-CA")} posts. Delete some old ones first.`);
}

// ---- Writing and planning ----

export const saveSocialPost = defineCommand({
  name: "social.save",
  permission: "marketing.manage",
  input: z.object({
    id: z.uuid().optional(),
    body: z.string().max(BODY_MAX, `Keep it under ${BODY_MAX.toLocaleString("en-CA")} characters`),
    versions: z.partialRecord(z.enum(NETWORK_KEYS), z.string().max(BODY_MAX)).default({}),
    networks: netList,
    pictures: z.array(z.uuid()).max(MAX_PICTURES, `A post takes up to ${MAX_PICTURES} pictures`).transform((v) => [...new Set(v)]),
    linkKind: z.enum(["none", "quote", "own"]),
    link: z.string().trim().max(1000).default(""),
    at: when,
    auto: z.boolean().default(false),
    repeatWeeks: z.number().int().refine((n) => REPEATS.some((r) => r.weeks === n), "Pick how often from the list").default(0),
  }),
  run: async ({ tx, actor }, v) => {
    const org = actor.organizationId;
    const old = v.id ? await lockPost(tx, org, v.id) : null;
    if (old?.doneAt) throw precondition("This one is already posted. Use Post again to make a new one from it.");
    if (v.auto || old?.auto) mayAuto(actor);
    const own = webUrl().safeParse(v.link);
    if (v.linkKind === "own" && !own.success) throw invalid("Enter the full address, starting with https://", { link: ["Enter the full address, starting with https://"] });
    const link = v.linkKind === "own" ? v.link : null;
    const scheduledAt = v.at ? new Date(localInputToIso(v.at, actor.timezone)!) : null;
    const moved = (old?.scheduledAt?.getTime() ?? null) !== (scheduledAt?.getTime() ?? null);
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) throw invalid("Pick a day and a time");
    if (scheduledAt && moved && scheduledAt.getTime() < Date.now() - 5 * 60_000) throw invalid("That time has passed. Pick a later one.", { at: ["That time has passed. Pick a later one."] });
    // Where it's already up stays on the post, so the record of it isn't lost.
    const up = old ? (Object.keys(old.posted) as Network[]) : [];
    const networks = NETWORK_KEYS.filter((k) => v.networks.includes(k) || up.includes(k));
    const versions = Object.fromEntries(networks.flatMap((n) => (v.versions[n]?.trim() ? [[n, v.versions[n]!.trim()]] : []))) as Versions;
    const body = v.body.trim();
    if (!body && !Object.keys(versions).length && !v.pictures.length) throw invalid("Write something or add a picture first.", { body: ["Write something or add a picture first."] });
    if (scheduledAt && !networks.length) throw invalid("Pick at least one place to post it.", { networks: ["Pick at least one place to post it."] });
    if (v.pictures.length) {
      const known = await tx.select({ id: files.id }).from(files).where(and(eq(files.organizationId, org), eq(files.entityType, SOCIAL), isNull(files.deletedAt), inArray(files.id, v.pictures)));
      if (known.length !== v.pictures.length) throw invalid("One of the pictures is gone. Take it off and add it again.");
    }
    if (v.linkKind === "quote") await countedLinks(tx, org, networks);
    const values = {
      body, versions, networks, pictures: v.pictures, linkKind: v.linkKind, link, scheduledAt, auto: v.auto && !!scheduledAt, repeatWeeks: scheduledAt ? v.repeatWeeks : 0,
      ...(moved ? { remindedAt: null, problems: {} } : {}),
    };
    if (!old) {
      await room(tx, org, 1);
      const [r] = await tx.insert(P).values({ ...values, organizationId: org, createdBy: actor.userId }).returning({ id: P.id });
      return r;
    }
    await tx.update(P).set(values).where(eq(P.id, old.id));
    // Taking off the last network that was left can finish it.
    await finish(tx, { ...old, ...values }, actor.timezone);
    return { id: old.id };
  },
});

/** Dragged to another day on the calendar. The time of day stays. */
export const moveSocialPost = defineCommand({
  name: "social.move",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid(), day: z.iso.date() }),
  run: async ({ tx, actor }, v) => {
    const p = await lockPost(tx, actor.organizationId, v.id);
    if (p.doneAt) throw precondition("This one is already posted.");
    if (p.auto) mayAuto(actor);
    if (!p.networks.length) throw precondition("Pick where to post it first.");
    const t = p.scheduledAt ? new TZDate(p.scheduledAt.getTime(), actor.timezone) : null;
    const at = new Date(localInputToIso(`${v.day}T${t ? `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}` : "10:00"}`, actor.timezone)!);
    if (at.getTime() === p.scheduledAt?.getTime()) return;
    if (at < new Date()) throw precondition("That time has passed. Pick a later day.");
    await tx.update(P).set({ scheduledAt: at, remindedAt: null, problems: {} }).where(eq(P.id, p.id));
  },
});

/** Post again: the same words and pictures as a fresh idea. */
export const copySocialPost = defineCommand({
  name: "social.copy",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    const p = await lockPost(tx, actor.organizationId, id);
    await room(tx, actor.organizationId, 1);
    const [r] = await tx
      .insert(P)
      .values({ organizationId: p.organizationId, body: p.body, versions: p.versions, networks: p.networks, pictures: p.pictures, linkKind: p.linkKind, link: p.link, createdBy: actor.userId })
      .returning({ id: P.id });
    return r;
  },
});

export const deleteSocialPost = defineCommand({
  name: "social.delete",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    const p = await lockPost(tx, actor.organizationId, id);
    if (p.auto && !p.doneAt) mayAuto(actor);
    await tx.delete(P).where(eq(P.id, p.id));
  },
});

/** Several ready-made posts at once, spread out from a day on. Each one still waits for its blanks and its picture. */
export const planSeveral = defineCommand({
  name: "social.planSeveral",
  permission: "marketing.manage",
  input: z.object({
    starters: z.array(z.string()).min(1, "Pick at least one").max(STARTERS.length),
    networks: netList.refine((n) => n.length > 0, "Pick at least one place to post"),
    from: z.iso.date(),
    every: z.number().int().min(1).max(31),
    time: z.string().regex(/^\d{2}:\d{2}$/),
  }),
  run: async ({ tx, actor }, v) => {
    const picked = STARTERS.filter((s) => v.starters.includes(s.key));
    if (!picked.length) throw invalid("Pick at least one");
    await room(tx, actor.organizationId, picked.length);
    const service = isServiceBusiness(actor.industries);
    if (service && picked.some((s) => s.link === "quote")) await countedLinks(tx, actor.organizationId, v.networks);
    const rows = picked.map((s, i) => ({
      organizationId: actor.organizationId, body: s.body, networks: v.networks, linkKind: (s.link === "quote" && !service ? "none" : s.link) as LinkKind,
      scheduledAt: new Date(localInputToIso(`${shiftIsoDay(v.from, i * v.every)}T${v.time}`, actor.timezone)!), createdBy: actor.userId,
    }));
    if (rows[0].scheduledAt < new Date()) throw invalid("That time has passed. Pick a later first day.", { from: ["That time has passed. Pick a later first day."] });
    await tx.insert(P).values(rows);
    return { count: rows.length };
  },
});

// ---- Posted ----

/** Up everywhere: close it, and plan the next one if it repeats. */
export async function finish(tx: Tx, p: SocialPost, timezone: string) {
  if (p.doneAt || !p.networks.length || !p.networks.every((n) => p.posted[n])) return null;
  let nextId = p.nextId;
  if (p.repeatWeeks && p.scheduledAt && !nextId) {
    let at = new TZDate(p.scheduledAt.getTime(), timezone);
    do at = addWeeks(at, p.repeatWeeks) as TZDate;
    while (at.getTime() <= Date.now());
    const [r] = await tx
      .insert(P)
      .values({ organizationId: p.organizationId, body: p.body, versions: p.versions, networks: p.networks, pictures: p.pictures, linkKind: p.linkKind, link: p.link, auto: p.auto, repeatWeeks: p.repeatWeeks, scheduledAt: new Date(at.getTime()), createdBy: p.createdBy })
      .returning({ id: P.id });
    nextId = r.id;
  }
  await tx.update(P).set({ doneAt: new Date(), nextId }).where(eq(P.id, p.id));
  return nextId;
}

export const markPosted = defineCommand({
  name: "social.markPosted",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid(), network: z.enum(NETWORK_KEYS), url: z.union([z.literal(""), webUrl("Paste the full address of the post, starting with https://")]).default("") }),
  run: async ({ tx, actor }, v) => {
    const p = await lockPost(tx, actor.organizationId, v.id);
    if (!p.networks.includes(v.network)) throw precondition(`This post isn't for ${network(v.network).name}.`);
    const was = p.posted[v.network];
    const posted: Posted = { ...p.posted, [v.network]: { ...(was ?? { at: new Date().toISOString(), by: actor.userName, how: "hand" }), ...(v.url ? { url: v.url } : {}) } };
    const problems = { ...p.problems };
    delete problems[v.network];
    await tx.update(P).set({ posted, problems }).where(eq(P.id, p.id));
    await finish(tx, { ...p, posted }, actor.timezone);
    const left = p.networks.filter((n) => !posted[n]);
    return { left };
  },
});

export const undoPosted = defineCommand({
  name: "social.undoPosted",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid(), network: z.enum(NETWORK_KEYS) }),
  run: async ({ tx, actor }, v) => {
    const p = await lockPost(tx, actor.organizationId, v.id);
    const posted = { ...p.posted };
    delete posted[v.network];
    // Whatever is true about that network now, a person has to look: it never goes out by itself after this.
    await tx.update(P).set({ posted, doneAt: null, auto: false }).where(eq(P.id, p.id));
  },
});

// ---- Settings ----

export const saveSocialSettings = defineCommand({
  name: "social.saveSettings",
  permission: "marketing.manage",
  input: z.object({ networks: netList, pages: z.partialRecord(z.enum(NETWORK_KEYS), z.union([z.literal(""), webUrl()])) }),
  run: async ({ tx, actor }, v) => {
    const pages = Object.fromEntries(Object.entries(v.pages).filter(([, u]) => u));
    await tx.insert(S).values({ organizationId: actor.organizationId, networks: v.networks, pages }).onConflictDoUpdate({ target: S.organizationId, set: { networks: v.networks, pages } });
  },
});

/** Connects, or changes which networks it posts to. An empty address keeps the saved one. */
export async function connectHook(actor: Actor, raw: { url: string; networks: string[] }) {
  assertCan(actor, "marketing.send");
  await checkChange.orThrow(actor, {});
  const networks = NETWORK_KEYS.filter((k) => raw.networks.includes(k));
  if (!networks.length) throw invalid("Pick at least one place it posts to.");
  const url = raw.url.trim();
  const old = await getConnection<HookMeta, { url: string }>(actor.organizationId, "social");
  const service = url ? hookService(url) : (old?.meta.service ?? null);
  if (!service || (!url && !old?.secret)) throw invalid("Paste the webhook address from Make or Zapier. It starts with https://hook. or https://hooks.zapier.com/hooks/catch/");
  await saveConnection(actor.organizationId, "social", { service, networks, at: url ? new Date().toISOString() : old!.meta.at } satisfies HookMeta, url ? { url } : undefined, actor.userId);
  return { service };
}

export async function disconnectHook(actor: Actor) {
  assertCan(actor, "marketing.send");
  await checkChange.orThrow(actor, {});
  await removeConnection(actor.organizationId, "social");
}

/** Connections are saved outside a command, so this runs the same checks on the plan and the account first. */
const checkChange = defineCommand({ name: "social.connect", permission: "marketing.send", input: z.object({}), run: async () => {} });

/** One made-up post, so Make or Zapier can learn what it will get. Marked as a test in what's sent. */
export async function testHook(actor: Actor) {
  assertCan(actor, "marketing.send");
  await checkChange.orThrow(actor, {});
  if (!(await rateLimit(`social-test:${actor.organizationId}`, 5, 300))) throw precondition("That's a lot of tests. Wait a few minutes.");
  const c = await getConnection<HookMeta, { url: string }>(actor.organizationId, "social");
  if (!c?.secret) throw precondition("Connect Make or Zapier first.");
  const n = c.meta.networks[0];
  const r = await sendToHook(c.secret.url, {
    event: "social_post", test: true, post_id: "test", network: n, network_name: network(n).name, business: actor.organizationName,
    text: "This is a test from Squall. Delete it if it shows up on your page.", link: null, picture: null, pictures: [], planned_for: null,
  });
  if (r.state !== "ok") throw precondition(r.why);
  return { service: c.meta.service };
}

export async function hookOf(organizationId: string) {
  const c = await getConnection<HookMeta, { url: string }>(organizationId, "social");
  return c?.secret ? { service: c.meta.service, networks: c.meta.networks.filter(isNetwork), url: c.secret.url } : null;
}

// ---- Reading ----

const slim = { id: P.id, body: P.body, versions: P.versions, networks: P.networks, pictures: P.pictures, scheduledAt: P.scheduledAt, auto: P.auto, repeatWeeks: P.repeatWeeks, posted: P.posted, problems: P.problems, doneAt: P.doneAt };

/** What a calendar page needs: the posts between two moments, everything whose time has come, and the ideas. */
export const socialBoard = (actor: Actor, from: Date, to: Date) =>
  query(actor, "marketing.view", async (tx) => {
    const mine = eq(P.organizationId, actor.organizationId);
    const [month, due, ideas, settings] = [
      await tx.select(slim).from(P).where(and(mine, gte(P.scheduledAt, from), lt(P.scheduledAt, to))).orderBy(asc(P.scheduledAt)).limit(400),
      await tx.select(slim).from(P).where(and(mine, isNull(P.doneAt), isNotNull(P.scheduledAt), lt(P.scheduledAt, new Date()))).orderBy(desc(P.scheduledAt)).limit(30),
      await tx.select(slim).from(P).where(and(mine, isNull(P.doneAt), isNull(P.scheduledAt))).orderBy(desc(P.updatedAt)).limit(60),
      await settingsIn(tx, actor.organizationId),
    ];
    const [any] = await tx.select({ id: P.id }).from(P).where(mine).limit(1);
    return { month, due, ideas, settings, any: !!any };
  });

export const socialPost = (actor: Actor, id: string) =>
  query(actor, "marketing.view", async (tx) => {
    const [row] = await tx.select({ p: P, by: user.name }).from(P).leftJoin(user, eq(user.id, P.createdBy)).where(and(eq(P.id, id), eq(P.organizationId, actor.organizationId)));
    if (!row) throw notFound("Post");
    const settings = await settingsIn(tx, actor.organizationId);
    const [next] = row.p.nextId ? await tx.select({ id: P.id, scheduledAt: P.scheduledAt }).from(P).where(and(eq(P.id, row.p.nextId), eq(P.organizationId, actor.organizationId))) : [];
    return {
      post: row.p, by: row.by, settings, next: next ?? null,
      each: row.p.networks.map((n) => {
        const link = linkOn(row.p, settings.links, n);
        const caption = captionFor(row.p, n, link);
        return { network: n, link, caption, notes: notesFor(n, caption, row.p.pictures.length, link) };
      }),
    };
  });

/** What posts brought in, by network: taps on the link, quote requests, and how many of those became customers. */
export const socialResults = (actor: Actor) =>
  query(actor, "marketing.view", async (tx) => {
    const rows = await tx.execute<{ target: string; taps: number; leads: number; won: number }>(sql`
      select t.target, t.scans as taps, count(l.id)::int as leads, count(l.customer_id)::int as won
      from tracking_links t left join leads l on l.tracking_link_id = t.id and l.deleted_at is null
      where t.organization_id = ${actor.organizationId} and t.target like 'social:%'
      group by t.id order by t.scans desc`);
    return rows.flatMap((r) => {
      const n = r.target.slice(7);
      return isNetwork(n) ? [{ network: n, taps: Number(r.taps), leads: Number(r.leads), won: Number(r.won) }] : [];
    });
  });

/** Recent job photos to pick from. The browser makes a copy for the post, so the job keeps its own. */
export const jobPhotos = (actor: Actor) =>
  query(actor, ["marketing.manage"], async (tx) => {
    if (!can(actor, "jobs.view")) return [];
    const rows = await tx
      .select({ id: files.id, kind: files.kind, createdAt: files.createdAt, jobId: jobs.id, number: jobs.number, title: jobs.title })
      .from(files)
      .innerJoin(jobs, and(eq(jobs.id, files.entityId), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)))
      .where(and(eq(files.organizationId, actor.organizationId), eq(files.entityType, "job"), isNull(files.deletedAt), inArray(files.contentType, ["image/jpeg", "image/png", "image/webp"]), or(eq(files.kind, "photo"), eq(files.kind, "photo_before"), eq(files.kind, "photo_after"))))
      .orderBy(desc(files.createdAt))
      .limit(120);
    const by = new Map<string, { jobId: string; number: number; title: string | null; photos: { id: string; kind: string; createdAt: string }[] }>();
    for (const r of rows) {
      const g = by.get(r.jobId) ?? { jobId: r.jobId, number: r.number, title: r.title, photos: [] };
      g.photos.unshift({ id: r.id, kind: r.kind, createdAt: r.createdAt.toISOString() });
      by.set(r.jobId, g);
    }
    return [...by.values()].slice(0, 20);
  });

export async function socialSetup(actor: Actor) {
  const settings = await query(actor, "marketing.view", (tx) => settingsIn(tx, actor.organizationId));
  const hook = await hookOf(actor.organizationId);
  // The address itself stays on the server.
  return { ...settings, hook: hook ? { service: hook.service, networks: hook.networks } : null };
}

export const plannedNames = (p: { networks: Network[]; posted: Posted }) => namesOf(p.networks.filter((n) => !p.posted[n]));
