import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import { organizations, outboundBlogs, outboundBookingTypes, outboundImages, outboundPages, outboundPostDays, outboundPosts } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { MAX_BODY, pictureIds, postProblem, postSummary, readMinutes } from "@/lib/blog";
import { escapeHtml } from "@/lib/html";
import { DEFAULT_STYLE, styleInput } from "@/lib/landing-pages";
import { slugify } from "@/lib/utils";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { agencyQuery, assertAgency, isLiveAgency, liveAgency } from "./gate";
import { publicPage } from "./pages";
import { publicBase } from "@/server/own-address";

/**
 * The agency's blog. A post shows once its moment has passed, so nothing has to run for one that was planned ahead.
 * Drafts and planned posts never leave the server for somebody who isn't signed in, not even by their address.
 */
const L = outboundBlogs;
const P = outboundPosts;
type Blog = typeof L.$inferSelect;
type Post = typeof P.$inferSelect;

const PER_PAGE = 10;
const orNull = <T extends z.ZodType>(t: T) => z.union([t, z.literal("").transform(() => null), z.null()]);
const words = (max: number) => z.string().trim().max(max).transform((v) => v || null);

/** The business's blog, made the first time it's needed. */
async function ownBlog(tx: Tx, actor: Actor): Promise<Blog> {
  const mine = () => tx.select().from(L).where(eq(L.organizationId, actor.organizationId));
  const [have] = await mine();
  if (have) return have;
  const [org] = await tx.select({ name: organizations.name, branding: organizations.branding }).from(organizations).where(eq(organizations.id, actor.organizationId));
  const base = slugify(org.name) || "blog";
  // Asked across every business, because the address is shared by all of them.
  const [taken] = await systemDb().select({ id: L.id }).from(L).where(eq(L.slug, base));
  const accent = org.branding?.primaryColor;
  await tx
    .insert(L)
    .values({ organizationId: actor.organizationId, title: `${org.name} blog`.slice(0, 100), slug: taken || base.length < 3 ? `${base}-${randomBytes(3).toString("hex")}` : base, style: { ...DEFAULT_STYLE, type: "slab", ...(accent && /^#[0-9a-f]{6}$/i.test(accent) ? { accent } : {}) } })
    .onConflictDoNothing({ target: L.organizationId });
  return (await mine())[0];
}

/** Pictures must be this business's own. */
async function assertPictures(tx: Tx, organizationId: string, ids: string[]) {
  const want = [...new Set(ids)];
  if (want.length && (await tx.select({ id: outboundImages.id }).from(outboundImages).where(and(eq(outboundImages.organizationId, organizationId), inArray(outboundImages.id, want)))).length !== want.length) throw notFound("Picture");
}

function address(raw: string | undefined) {
  if (!raw?.trim()) return "";
  const slug = slugify(raw);
  if (slug.length < 3) throw invalid("Use at least 3 letters or numbers in the address", { slug: ["Use at least 3 letters or numbers"] });
  return slug;
}

export const saveBlog = defineCommand({
  name: "outbound.saveBlog",
  permission: "leads.edit",
  input: z.object({
    title: z.string().trim().min(1, "Name your blog").max(100),
    slug: z.string().trim().max(80),
    intro: words(400),
    style: styleInput,
    /** "page:<id>", "book:<id>" or empty. */
    next: z.string().regex(/^(|(page|book):[0-9a-f-]{36})$/),
    nextTitle: words(120),
    nextBody: words(400),
    nextButton: words(40),
  }),
  run: async ({ tx, actor }, { slug: raw, next, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const blog = await ownBlog(tx, actor);
    const slug = address(raw) || blog.slug;
    if ((await systemDb().select({ id: L.id }).from(L).where(and(eq(L.slug, slug), ne(L.id, blog.id)))).length) throw invalid("That address is taken. Try another one.", { slug: ["That address is taken"] });
    const [kind, id] = next.split(":");
    if (kind === "page") {
      const [p] = await tx.select({ id: outboundPages.id }).from(outboundPages).where(and(eq(outboundPages.id, id), eq(outboundPages.organizationId, org)));
      if (!p) throw notFound("Page");
    }
    if (kind === "book" && !(await tx.select({ id: outboundBookingTypes.id }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, id), eq(outboundBookingTypes.organizationId, org)))).length) throw notFound("Booking page");
    await tx.update(L).set({ ...v, slug, nextPageId: kind === "page" ? id : null, bookingId: kind === "book" ? id : null }).where(eq(L.id, blog.id));
    return { slug };
  },
});

async function postRow(tx: Tx, organizationId: string, id: string): Promise<Post> {
  const [p] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Post");
  return p;
}

const postInput = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(1, "Give it a title").max(160),
  slug: z.string().trim().max(120).optional(),
  summary: words(300),
  body: z.string().max(MAX_BODY, "That's longer than a post can be. Split it in two."),
  coverId: orNull(z.uuid()),
  coverAlt: words(200),
  topic: words(40),
  author: words(80),
});
export type PostInput = z.input<typeof postInput>;

export const savePost = defineCommand({
  name: "outbound.savePost",
  permission: "leads.edit",
  input: postInput,
  run: async ({ tx, actor }, { id, slug: raw, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    // Also puts two saves at once in line, so they can't both take the same address.
    const blog = await ownBlog(tx, actor);
    await tx.select({ id: L.id }).from(L).where(eq(L.id, blog.id)).for("update");
    await assertPictures(tx, org, [...(v.coverId ? [v.coverId] : []), ...pictureIds(v.body)]);
    const taken = async (slug: string) => (await tx.select({ id: P.id }).from(P).where(and(eq(P.organizationId, org), eq(P.slug, slug), id ? ne(P.id, id) : undefined))).length > 0;
    let slug = address(raw);
    if (slug && (await taken(slug))) throw invalid("Another post has that address", { slug: ["Another post has that address"] });
    if (id) {
      const p = await postRow(tx, org, id);
      const problem = p.publishedAt ? postProblem(v) : null;
      if (problem) throw precondition(`${problem}. This post is ${p.publishedAt! > new Date() ? "planned" : "out"}, so it has to stay complete.`);
      slug ||= p.slug;
      const read = !!p.publishedAt && p.publishedAt <= new Date();
      const oldSlugs = slug === p.slug ? p.oldSlugs : [...new Set([...p.oldSlugs, ...(read ? [p.slug] : [])])].filter((s) => s !== slug).slice(-20);
      await tx.update(P).set({ ...v, slug, oldSlugs }).where(eq(P.id, id));
      return { id, slug };
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(P).where(eq(P.organizationId, org));
    if (n >= 1000) throw precondition("You have 1,000 posts. Delete one first.");
    if (!slug) {
      const base = slugify(v.title).slice(0, 44).replace(/-+$/, "");
      slug = base.length < 3 ? `post-${randomBytes(3).toString("hex")}` : base;
      for (let i = 2; await taken(slug); i++) slug = i > 50 ? `${base}-${randomBytes(3).toString("hex")}` : `${base}-${i}`;
    }
    const [r] = await tx.insert(P).values({ organizationId: org, ...v, slug, createdBy: actor.userId }).returning({ id: P.id, slug: P.slug });
    return r;
  },
});

/** Puts a post out now, on a date, or takes it back to a draft. */
export const publishPost = defineCommand({
  name: "outbound.publishPost",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), at: z.union([z.literal("now"), z.iso.datetime({ offset: true }).transform((v) => new Date(v)), z.null()]) }),
  run: async ({ tx, actor }, { id, at }) => {
    await assertAgency(tx, actor);
    const p = await postRow(tx, actor.organizationId, id);
    const problem = at ? postProblem(p) : null;
    if (problem) throw precondition(`${problem}.`);
    const when = at === "now" ? new Date() : at;
    if (when && when.getTime() > Date.now() + 366 * 86400_000) throw invalid("Pick a time within a year", { at: ["Pick a time within a year"] });
    if (when && when.getFullYear() < 1995) throw invalid("Check the year", { at: ["Check the year"] });
    await tx.update(P).set({ publishedAt: when }).where(eq(P.id, id));
    return { publishedAt: when };
  },
});

export const deletePost = defineCommand({
  name: "outbound.deletePost",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await postRow(tx, actor.organizationId, id);
    await tx.delete(P).where(eq(P.id, id));
  },
});

const views = sql<number>`(select coalesce(sum(d.views), 0)::int from outbound_post_days d where d.post_id = "outbound_posts"."id")`;

/** Everything on the blog screen: how it's set up, the posts, and what can come after one. */
export const blogHome = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const blog = await ownBlog(tx, actor);
    const posts = await tx.select({ id: P.id, title: P.title, slug: P.slug, topic: P.topic, publishedAt: P.publishedAt, updatedAt: P.updatedAt, views }).from(P).where(eq(P.organizationId, org)).orderBy(sql`${P.publishedAt} desc nulls first`, desc(P.updatedAt)).limit(1000);
    const pages = await tx.select({ id: outboundPages.id, name: outboundPages.name, kind: outboundPages.kind, live: outboundPages.live }).from(outboundPages).where(and(eq(outboundPages.organizationId, org), sql`not exists (select 1 from outbound_page_tests t where t.other_id = "outbound_pages"."id" and t.ended_at is null)`)).orderBy(outboundPages.name).limit(200);
    const books = await tx.select({ id: outboundBookingTypes.id, name: outboundBookingTypes.name, live: outboundBookingTypes.active }).from(outboundBookingTypes).where(eq(outboundBookingTypes.organizationId, org)).orderBy(outboundBookingTypes.name);
    return { blog, posts, pages, books };
  });

export const postDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [post] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, actor.organizationId)));
    if (!post) throw notFound("Post");
    const [n] = await tx.select({ views }).from(P).where(eq(P.id, id));
    return { post, views: n.views };
  });

/** Topics used before, so the same one isn't spelled two ways. */
export const postTopics = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => ({ blog: await ownBlog(tx, actor), topics: (await tx.selectDistinct({ topic: P.topic }).from(P).where(and(eq(P.organizationId, actor.organizationId), isNotNull(P.topic))).orderBy(P.topic)).map((t) => t.topic!) }));

// ---- What visitors see ----

const out = (organizationId: string) => and(eq(P.organizationId, organizationId), isNotNull(P.publishedAt), lte(P.publishedAt, new Date()));
const listed = { slug: P.slug, title: P.title, summary: P.summary, body: P.body, coverId: P.coverId, coverAlt: P.coverAlt, topic: P.topic, publishedAt: P.publishedAt, updatedAt: P.updatedAt };
const card = (p: Pick<Post, keyof typeof listed>) => ({ slug: p.slug, title: p.title, summary: postSummary(p, 200), coverId: p.coverId, coverAlt: p.coverAlt ?? "", topic: p.topic, publishedAt: p.publishedAt!, minutes: readMinutes(p.body) });
export type PostCard = ReturnType<typeof card>;

async function openBlog(slug: string) {
  const db = systemDb() as unknown as Tx;
  const [blog] = await db.select().from(L).where(eq(L.slug, slug));
  const org = blog ? await liveAgency(db, blog.organizationId) : null;
  // Nobody can open a blog before its first post is out.
  if (!blog || !org || !(await db.select({ id: P.id }).from(P).where(out(org.id)).limit(1)).length) return null;
  const face = { id: org.id, name: org.name, phone: org.phone, timezone: org.timezone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl };
  return { db, blog, org: face, shown: { title: blog.title, slug: blog.slug, intro: blog.intro, style: blog.style } };
}

export async function publicBlog(slug: string, o: { topic?: string; page?: number } = {}) {
  const f = await openBlog(slug);
  if (!f) return null;
  const topics = (await f.db.select({ topic: P.topic }).from(P).where(and(out(f.org.id), isNotNull(P.topic))).groupBy(P.topic).orderBy(desc(sql`count(*)`), P.topic).limit(20)).map((t) => t.topic!);
  const topic = o.topic && topics.includes(o.topic) ? o.topic : null;
  const where = and(out(f.org.id), topic ? eq(P.topic, topic) : undefined);
  const [{ n }] = await f.db.select({ n: sql<number>`count(*)::int` }).from(P).where(where);
  const pages = Math.max(1, Math.ceil(n / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(o.page || 1)));
  const posts = await f.db.select(listed).from(P).where(where).orderBy(desc(P.publishedAt)).limit(PER_PAGE).offset((page - 1) * PER_PAGE);
  return { blog: f.shown, org: f.org, topics, topic, page, pages, posts: posts.map(card) };
}

/** What comes after a post, if it can be opened right now. */
async function whatNext(db: Tx, blog: Blog) {
  const say = { title: blog.nextTitle, body: blog.nextBody };
  if (blog.nextPageId) {
    const [p] = await db.select({ slug: outboundPages.slug, kind: outboundPages.kind }).from(outboundPages).where(and(eq(outboundPages.id, blog.nextPageId), eq(outboundPages.organizationId, blog.organizationId), eq(outboundPages.live, true)));
    if (p?.kind === "form") {
      const page = await publicPage(p.slug);
      return page && { ...say, kind: "form" as const, form: { slug: page.slug, name: page.name, form: page.form } };
    }
    return p ? { ...say, kind: "link" as const, href: `/l/${p.slug}`, button: blog.nextButton ?? "Take a look" } : null;
  }
  if (!blog.bookingId) return null;
  const [t] = await db.select({ slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, blog.bookingId), eq(outboundBookingTypes.organizationId, blog.organizationId), eq(outboundBookingTypes.active, true)));
  return t ? { ...say, kind: "link" as const, href: `/b/${t.slug}`, button: blog.nextButton ?? "Pick a time" } : null;
}

/** One post. `moved` when it had this address before. */
export async function publicPost(blogSlug: string, postSlug: string) {
  const f = await openBlog(blogSlug);
  if (!f) return null;
  const [p] = await f.db.select().from(P).where(and(out(f.org.id), eq(P.slug, postSlug)));
  if (!p) {
    const [now] = await f.db.select({ slug: P.slug }).from(P).where(and(out(f.org.id), sql`${P.oldSlugs} @> ${JSON.stringify([postSlug])}::jsonb`)).orderBy(desc(P.publishedAt)).limit(1);
    return now ? { moved: now.slug } : null;
  }
  const more = await f.db.select(listed).from(P).where(and(out(f.org.id), ne(P.id, p.id))).orderBy(p.topic ? sql`(${P.topic} is not distinct from ${p.topic}) desc` : desc(P.publishedAt), desc(P.publishedAt)).limit(3);
  return {
    moved: null,
    blog: f.shown,
    org: f.org,
    post: { ...card(p), id: p.id, body: p.body, author: p.author, updatedAt: p.updatedAt > p.publishedAt! ? p.updatedAt : p.publishedAt!, description: postSummary(p) },
    more: more.map(card),
    next: await whatNext(f.db, f.blog),
  };
}
export type PublicPost = Extract<NonNullable<Awaited<ReturnType<typeof publicPost>>>, { moved: null }>;

export async function countPostView(postId: string, organizationId: string, timezone: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  await systemDb().insert(outboundPostDays).values({ organizationId, postId, day, views: 1 }).onConflictDoUpdate({ target: [outboundPostDays.postId, outboundPostDays.day], set: { views: sql`${outboundPostDays.views} + 1` } });
}

/** XML can't hold most control characters, even escaped. */
const xml = (s: string) => escapeHtml(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ""));

/** For readers and tools that watch a blog for new posts. */
export async function blogFeed(slug: string): Promise<string | null> {
  const f = await openBlog(slug);
  if (!f) return null;
  const home = `${await publicBase(f.org.id)}/blog/${f.blog.slug}`;
  const posts = await f.db.select(listed).from(P).where(out(f.org.id)).orderBy(desc(P.publishedAt)).limit(20);
  const items = posts.map((p) => `<item><title>${xml(p.title)}</title><link>${home}/${p.slug}</link><guid>${home}/${p.slug}</guid><pubDate>${p.publishedAt!.toUTCString()}</pubDate>${p.topic ? `<category>${xml(p.topic)}</category>` : ""}<description>${xml(postSummary(p, 300))}</description></item>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(f.blog.title)}</title><link>${home}</link><atom:link href="${home}/feed.xml" rel="self" type="application/rss+xml"/><description>${xml(f.blog.intro ?? f.blog.title)}</description>${items.join("")}</channel></rss>`;
}

/** Blogs with something to read, for robots.txt. All of them, or one business's. */
export async function liveBlogs(organizationId?: string): Promise<{ slug: string; home: string }[]> {
  const rows = await systemDb().select({ slug: L.slug, org: organizations }).from(L).innerJoin(organizations, eq(organizations.id, L.organizationId)).where(and(organizationId ? eq(L.organizationId, organizationId) : undefined, sql`exists (select 1 from outbound_posts p where p.organization_id = ${L.organizationId} and p.published_at <= now())`)).orderBy(L.slug).limit(500);
  return Promise.all(rows.filter((r) => isLiveAgency(r.org)).map(async (r) => ({ slug: r.slug, home: `${await publicBase(r.org.id)}/blog/${r.slug}` })));
}

/** Every post for search engines. */
export async function blogSitemap(slug: string): Promise<string | null> {
  const f = await openBlog(slug);
  if (!f) return null;
  const home = `${await publicBase(f.org.id)}/blog/${f.blog.slug}`;
  const posts = await f.db.select({ slug: P.slug, updatedAt: P.updatedAt }).from(P).where(out(f.org.id)).orderBy(desc(P.publishedAt)).limit(1000);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${home}</loc></url>${posts.map((p) => `<url><loc>${home}/${p.slug}</loc><lastmod>${p.updatedAt.toISOString()}</lastmod></url>`).join("")}</urlset>`;
}
