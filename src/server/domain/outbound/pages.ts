import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { outboundBookingTypes, outboundPageDays, outboundPageTests, outboundPages, outboundProducts, outboundProspects, outboundSubmissions } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { signBrief } from "@/server/security/signed";
import { RECORD_KINDS, answerProblem, askedFields, blockInput, fillBlocks, formInput, overCountdowns, pageProblem, pointsFor, resultFor, resultsOf, sendsOn, shownPoints, showsForm, styleInput, type Block, type PageForm, type ShownResult } from "@/lib/landing-pages";
import { cleanSource } from "@/lib/page-numbers";
import { normalizePhone } from "@/lib/phone";
import { fillSaved, savedIn, type Saved } from "@/lib/saved-details";
import type { Side } from "@/lib/split-test";
import { slugify } from "@/lib/utils";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { notifyAboutProspect } from "../notifications";
import { agencyQuery, assertAgency, assertList, assertMember, detailsChanged, liveAgency, recordActivity, visitorCtx } from "./gate";
import { attachFormFiles, keepFormFile, stillThere } from "./form-files";
import { changeScore, changeTags, cleanTag, fieldsIn } from "./contacts";
import { adInput, fromAd, intakeProspect, plainName } from "./intake";
import { countSource, type Seen } from "./page-numbers";
import { publicSaved, savedOf } from "./saved";
import { assertPictures } from "./pictures";
import { productsForPage } from "./shop";
import { visitorReport } from "./site-checks";

const G = outboundPages;
const S = outboundSubmissions;
const T = outboundPageTests;
type Page = typeof G.$inferSelect;

// ---- Making ----

const orNull = <T extends z.ZodType>(t: T) => z.union([t, z.literal(""), z.null()]).transform((v) => (v || null) as string | null);
const pageInput = z.object({
  id: z.uuid().optional(),
  kind: z.enum(["page", "form"]),
  name: z.string().trim().min(1, "Name it").max(100),
  slug: z.string().trim().toLowerCase().max(60).optional(),
  blocks: z.array(blockInput).max(30, "Use up to 30 sections"),
  form: formInput,
  style: styleInput,
  listed: z.boolean(),
  description: z.string().trim().max(300).transform((v) => v || null),
  pixelId: orNull(z.string().trim().regex(/^\d{6,20}$/, "A Meta Pixel ID is only digits")),
  tag: z.string().transform((v) => cleanTag(v) || null),
  listId: orNull(z.uuid()),
  ownerId: orNull(z.uuid()),
});

async function pageRow(tx: Tx, organizationId: string, id: string): Promise<Page> {
  const [p] = await tx.select().from(G).where(and(eq(G.id, id), eq(G.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Page");
  return p;
}

/** Pictures, booking pages and the next page must be this business's own. */
async function assertRefs(tx: Tx, organizationId: string, blocks: Block[], form: PageForm) {
  await assertPictures(tx, organizationId, blocks.flatMap((b) => (b.type === "hero" || b.type === "image" ? [{ id: b.image, alt: b.alt }] : [])));
  const books = [...new Set([...blocks.flatMap((b) => (b.type === "booking" && b.bookingId ? [b.bookingId] : [])), ...(form.after === "book" && form.bookingId ? [form.bookingId] : []), ...resultsOf(form).flatMap((r) => (r.to === "book" && r.toId ? [r.toId] : []))])];
  if (books.length && (await tx.select({ id: outboundBookingTypes.id }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, organizationId), inArray(outboundBookingTypes.id, books)))).length !== books.length) throw notFound("Booking page");
  const sells = [...new Set(blocks.flatMap((b) => (b.type === "buy" && b.productId ? [b.productId] : [])))];
  if (sells.length && (await tx.select({ id: outboundProducts.id }).from(outboundProducts).where(and(eq(outboundProducts.organizationId, organizationId), inArray(outboundProducts.id, sells)))).length !== sells.length) throw notFound("Product");
  const next = [...new Set([...(form.after === "page" && form.nextPageId ? [form.nextPageId] : []), ...resultsOf(form).flatMap((r) => (r.to === "page" && r.toId ? [r.toId] : []))])];
  if (next.length && (await tx.select({ id: G.id }).from(G).where(and(eq(G.organizationId, organizationId), inArray(G.id, next)))).length !== next.length) throw notFound("Next page");
}

const savedKeys = async (tx: Tx, organizationId: string) => Object.keys(await savedOf(tx, organizationId));

export const savePage = defineCommand({
  name: "outbound.savePage",
  permission: "leads.edit",
  input: pageInput,
  run: async ({ tx, actor }, { id, slug, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    await assertList(tx, actor, v.listId);
    await assertMember(tx, actor, v.ownerId);
    await assertRefs(tx, org, v.blocks, v.form);
    const address = slug ? slugify(slug).slice(0, 60) : "";
    if (slug && address.length < 3) throw invalid("Use at least 3 letters or numbers in the address", { slug: ["Use at least 3 letters or numbers"] });
    if (address) {
      // Asked across every business, because the address is shared by all of them.
      const [other] = await systemDb().select({ id: G.id }).from(G).where(eq(G.slug, address));
      if (other && other.id !== id) throw invalid("That address is taken. Try another one.", { slug: ["That address is taken"] });
    }
    if (id) {
      const p = await pageRow(tx, org, id);
      const problem = pageProblem(v, await savedKeys(tx, org));
      if (p.live && problem) throw precondition(`${problem}.`);
      const [r] = await tx.update(G).set({ ...v, ...(address ? { slug: address } : {}) }).where(eq(G.id, id)).returning({ id: G.id, slug: G.slug });
      return r;
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(G).where(eq(G.organizationId, org));
    if (n >= 200) throw precondition("You have 200 pages. Delete one first.");
    const [r] = await tx.insert(G).values({ organizationId: org, ...v, slug: address || `${slugify(v.name).slice(0, 40) || "page"}-${randomBytes(3).toString("hex")}`, createdBy: actor.userId }).returning({ id: G.id, slug: G.slug });
    return r;
  },
});

export const setPageLive = defineCommand({
  name: "outbound.setPageLive",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), live: z.boolean() }),
  run: async ({ tx, actor }, { id, live }) => {
    await assertAgency(tx, actor);
    const p = await pageRow(tx, actor.organizationId, id);
    const problem = live ? pageProblem(p as { kind: "page"; blocks: Block[]; form: PageForm }, await savedKeys(tx, actor.organizationId)) : null;
    if (problem) throw precondition(`${problem}.`);
    if (live && (await tx.select({ id: T.id }).from(T).where(and(eq(T.otherId, id), isNull(T.endedAt)))).length) throw precondition("This is version B of another page. Start the test there and visitors will see it.");
    await tx.update(G).set({ live }).where(eq(G.id, id));
    return { slug: p.slug };
  },
});

export const copyPage = defineCommand({
  name: "outbound.copyPage",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const { id: _id, createdAt: _c, updatedAt: _u, ...p } = await pageRow(tx, actor.organizationId, id);
    const [r] = await tx.insert(G).values({ ...p, name: `${p.name.slice(0, 90)} (copy)`, slug: `${p.slug.slice(0, 50)}-${randomBytes(3).toString("hex")}`, live: false, listed: false, createdBy: actor.userId }).returning({ id: G.id });
    return r;
  },
});

export const deletePage = defineCommand({
  name: "outbound.deletePage",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await pageRow(tx, actor.organizationId, id);
    await tx.delete(G).where(eq(G.id, id));
  },
});

// ---- Two versions of a page ----

/** Writes version B: a copy to change. Visitors only see it once the test is started. */
export const makeVersion = defineCommand({
  name: "outbound.makeVersion",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const { id: _id, createdAt: _c, updatedAt: _u, ...p } = await pageRow(tx, actor.organizationId, id);
    if (p.kind !== "page") throw precondition("Only pages can be compared, not forms for another site.");
    if ((await tx.select({ id: T.id }).from(T).where(and(isNull(T.endedAt), or(eq(T.pageId, id), eq(T.otherId, id))))).length) throw precondition("This page already has another version.");
    const [b] = await tx.insert(G).values({ ...p, name: `${p.name.slice(0, 86)}, version B`, slug: `${p.slug.slice(0, 50)}-${randomBytes(3).toString("hex")}`, live: false, listed: false, createdBy: actor.userId }).returning({ id: G.id });
    await tx.insert(T).values({ organizationId: actor.organizationId, pageId: id, otherId: b.id });
    return b;
  },
});

async function openTest(tx: Tx, organizationId: string, pageId: string) {
  const [t] = await tx.select().from(T).where(and(eq(T.pageId, pageId), eq(T.organizationId, organizationId), isNull(T.endedAt))).for("update");
  if (!t) throw notFound("Test");
  const a = await pageRow(tx, organizationId, pageId);
  const b = t.otherId ? await pageRow(tx, organizationId, t.otherId).catch(() => null) : null;
  return { t, a, b };
}

/** From now on half the visitors see version B at the page's own address. */
export const startTest = defineCommand({
  name: "outbound.startTest",
  permission: "leads.edit",
  input: z.object({ pageId: z.uuid() }),
  run: async ({ tx, actor }, { pageId }) => {
    await assertAgency(tx, actor);
    const { t, a, b } = await openTest(tx, actor.organizationId, pageId);
    if (!b) throw precondition("Version B was deleted. End this and make a new one.");
    if (t.startedAt) return;
    if (!a.live) throw precondition("Put the page live first.");
    const problem = pageProblem(b as { kind: "page"; blocks: Block[]; form: PageForm }, await savedKeys(tx, actor.organizationId));
    if (problem) throw precondition(`Version B isn't ready. ${problem}.`);
    if (JSON.stringify([a.blocks, a.form, a.style]) === JSON.stringify([b.blocks, b.form, b.style])) throw precondition("Version B is still the same. Change something in it first.");
    await tx.update(T).set({ startedAt: new Date() }).where(eq(T.id, t.id));
  },
});

/**
 * Ends the test. When version B is kept, the page takes over its words and version B gets the old ones, so nothing is
 * lost. Before it started, ending it only throws version B away.
 */
export const endTest = defineCommand({
  name: "outbound.endTest",
  permission: "leads.edit",
  input: z.object({ pageId: z.uuid(), keep: z.enum(["a", "b"]) }),
  run: async ({ tx, actor }, { pageId, keep }) => {
    await assertAgency(tx, actor);
    const { t, a, b } = await openTest(tx, actor.organizationId, pageId);
    if (!t.startedAt) {
      await tx.delete(T).where(eq(T.id, t.id));
      if (b) await tx.delete(G).where(eq(G.id, b.id));
      return;
    }
    if (keep === "b" && !b) throw precondition("Version B was deleted, so it can't be kept.");
    if (b) {
      const words = (p: Page) => ({ blocks: p.blocks, form: p.form, style: p.style, description: p.description });
      if (keep === "b") {
        const problem = pageProblem(b as { kind: "page"; blocks: Block[]; form: PageForm }, await savedKeys(tx, actor.organizationId));
        if (problem) throw precondition(`Version B isn't ready. ${problem}.`);
        await tx.update(G).set(words(b)).where(eq(G.id, a.id));
      }
      await tx.update(G).set({ ...(keep === "b" ? words(a) : {}), name: `${a.name.slice(0, 82)}, not kept` }).where(eq(G.id, b.id));
    }
    await tx.update(T).set({ endedAt: new Date(), kept: keep }).where(eq(T.id, t.id));
  },
});

/** Which version a visitor gets. Worked out from where they're coming from each time, so nothing is stored about them. */
export const sideFor = (testId: string, visitor: string): Side => (createHash("sha256").update(`${testId}:${visitor}`).digest()[0] % 2 ? "b" : "a");

// ---- Reading ----

const views = sql<number>`(select coalesce(sum(d.views), 0)::int from outbound_page_days d where d.page_id = "outbound_pages"."id")`;
const sentIn = sql<number>`(select count(*)::int from outbound_submissions s where s.page_id = "outbound_pages"."id")`;

const sentTo = (side: Side) => sql<number>`(select count(*)::int from outbound_submissions s where s.test_id = "outbound_page_tests"."id" and s.side = ${side})`;

export const listPages = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) =>
    tx.select({ id: G.id, kind: G.kind, name: G.name, slug: G.slug, live: G.live, blocks: G.blocks, views, sentIn }).from(G).where(and(eq(G.organizationId, actor.organizationId), sql`not exists (select 1 from outbound_page_tests t where t.other_id = "outbound_pages"."id" and t.ended_at is null)`)).orderBy(desc(G.live), desc(G.createdAt)).limit(200),
  );

export const pageDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [page] = await tx.select().from(G).where(and(eq(G.id, id), eq(G.organizationId, actor.organizationId)));
    if (!page) throw notFound("Page");
    const [n] = await tx.select({ views, sentIn }).from(G).where(eq(G.id, id));
    const people = await tx
      .select({ id: S.id, prospectId: S.prospectId, company: outboundProspects.company, name: outboundProspects.contactName, answers: S.answers, points: S.points, result: S.result, from: S.from, isNew: S.isNew, createdAt: S.createdAt })
      .from(S)
      .leftJoin(outboundProspects, eq(outboundProspects.id, S.prospectId))
      .where(and(eq(S.pageId, id), eq(S.organizationId, actor.organizationId)))
      .orderBy(desc(S.createdAt))
      .limit(100);
    const there = await stillThere(tx, actor.organizationId, people.flatMap((p) => p.answers.flatMap((a) => a.files ?? [])));
    const tests = await tx
      .select({ id: T.id, pageId: T.pageId, otherId: T.otherId, viewsA: T.viewsA, viewsB: T.viewsB, startedAt: T.startedAt, endedAt: T.endedAt, kept: T.kept, sentA: sentTo("a"), sentB: sentTo("b") })
      .from(T)
      .where(and(eq(T.organizationId, actor.organizationId), or(eq(T.pageId, id), and(eq(T.otherId, id), isNull(T.endedAt)))))
      .orderBy(desc(T.createdAt))
      .limit(10);
    const mine = tests.filter((t) => t.pageId === id);
    const other = tests.find((t) => t.otherId === id);
    const [home] = other ? await tx.select({ id: G.id, name: G.name }).from(G).where(eq(G.id, other.pageId)) : [];
    return { page, ...n, people: people.map((p) => ({ ...p, answers: p.answers.map((a) => ({ ...a, files: a.files?.map((x) => ({ ...x, gone: !there.has(x.id) })) })) })), test: mine.find((t) => !t.endedAt) ?? null, past: mine.filter((t) => t.endedAt), versionOf: home ? { ...home, running: !!other?.startedAt } : null };
  });

// ---- What visitors see ----

async function livePage(slug: string) {
  const db = systemDb() as unknown as Tx;
  const [page] = await db.select().from(G).where(and(eq(G.slug, slug), eq(G.live, true)));
  const org = page ? await liveAgency(db, page.organizationId) : null;
  return page && org ? { page, org } : null;
}

/** `visitor` tells people apart while two versions are compared. Without it (search engines, link previews) it's always the page itself. */
export async function publicPage(slug: string, visitor: string | null = null) {
  const f = await livePage(slug);
  if (!f) return null;
  const { page: a, org } = f;
  const [t] = visitor ? await systemDb().select().from(T).where(and(eq(T.pageId, a.id), isNotNull(T.startedAt), isNull(T.endedAt))) : [];
  const side = t && visitor ? sideFor(t.id, visitor) : "a";
  const [b] = side === "b" && t.otherId ? await systemDb().select().from(G).where(and(eq(G.id, t.otherId), eq(G.organizationId, org.id))) : [];
  const p = b && !pageProblem(b as { kind: "page"; blocks: Block[]; form: PageForm }) ? { ...a, slug: b.slug, blocks: b.blocks, form: b.form, style: b.style, description: b.description } : a;
  const ids = p.blocks.flatMap((b) => (b.type === "booking" && b.bookingId ? [b.bookingId] : []));
  const books = ids.length ? await systemDb().select({ id: outboundBookingTypes.id, slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true), inArray(outboundBookingTypes.id, ids))) : [];
  const sells = await productsForPage(org, p.blocks.flatMap((b) => (b.type === "buy" && b.productId ? [b.productId] : [])));
  // The address people go to afterwards stays on the server until they've sent the form.
  const { button, consent } = p.form;
  // So do what each answer is worth, and which of your own fields it's saved to.
  const fields = p.form.fields.map((q) => ({ ...q, saveTo: "", points: undefined }));
  const saved: Saved = savedIn(JSON.stringify([p.blocks, button, p.description])).length ? await publicSaved(org.id) : {};
  return { id: p.id, kind: p.kind as "page" | "form", name: p.name, slug: p.slug, blocks: fillBlocks(overCountdowns(p.blocks), saved), form: { fields, button: fillSaved(button, saved), consent }, style: p.style, listed: p.listed, description: p.description && fillSaved(p.description, saved), pixelId: p.pixelId, test: t ? { id: t.id, side: (p === a ? "a" : "b") as Side } : null, books: Object.fromEntries(books.map((b) => [b.id, b.slug])) as Record<string, string>, sells, org: { id: org.id, name: org.name, phone: org.phone, timezone: org.timezone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl } };
}
export type PublicPage = NonNullable<Awaited<ReturnType<typeof publicPage>>>;

const today = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
export async function countView(pageId: string, organizationId: string, timezone: string, test: { id: string; side: Side } | null = null, seen: Seen | null = null) {
  if (test) await systemDb().update(T).set(test.side === "a" ? { viewsA: sql`${T.viewsA} + 1` } : { viewsB: sql`${T.viewsB} + 1` }).where(and(eq(T.id, test.id), isNull(T.endedAt)));
  const day = today(timezone);
  await systemDb().insert(outboundPageDays).values({ organizationId, pageId, day, views: 1 }).onConflictDoUpdate({ target: [outboundPageDays.pageId, outboundPageDays.day], set: { views: sql`${outboundPageDays.views} + 1` } });
  if (seen) await countSource({ id: pageId, organizationId, day }, seen, "views");
}
/** Somebody answered the first question. Whatever they typed stays with them until they send it. */
export async function formStarted(slug: string, seen: Seen) {
  const f = await formAt(slug);
  if (f && (f.page.kind === "form" || showsForm(f.words.blocks))) await countSource({ id: f.page.id, organizationId: f.org.id, day: today(f.org.timezone) }, seen, "starts");
}

const tidy = (v: unknown) => plainName(typeof v === "string" ? v : "", 60) || undefined;
const submitInput = z.object({
  answers: z.record(z.string().max(12), z.union([z.string().max(5000), z.array(z.string().max(100)).max(30)])),
  agreed: z.boolean().default(false),
  timezone: z.string().max(60).optional(),
  from: z.object({ source: z.unknown().transform(tidy), medium: z.unknown().transform(tidy), campaign: z.unknown().transform(tidy) }).partial().default({}),
  /** The same as `from`, in the words the visits are counted under. */
  via: z.unknown().optional().transform((v) => cleanSource(v) || null),
  click: adInput,
});

export type AfterForm = { thanks: { title: string; body: string } } | { go: string } | { result: ShownResult };

const DAY = 86400_000;
/**
 * Which page a form belongs to, and which version it was on. Version B's form counts for the page it stands in for,
 * also for a day after the test ends, because someone may still have it open.
 */
async function formAt(slug: string) {
  const db = systemDb() as unknown as Tx;
  const f = await livePage(slug);
  if (f) {
    const [t] = await db.select({ id: T.id }).from(T).where(and(eq(T.pageId, f.page.id), isNotNull(T.startedAt), isNull(T.endedAt)));
    return { ...f, words: f.page, test: t ? { testId: t.id, side: "a" as Side } : null };
  }
  const [x] = await db.select({ t: T, b: G }).from(T).innerJoin(G, eq(G.id, T.otherId)).where(and(eq(G.slug, slug), isNotNull(T.startedAt), or(isNull(T.endedAt), gt(T.endedAt, new Date(Date.now() - DAY))))).orderBy(desc(T.startedAt)).limit(1);
  const [a] = x ? await db.select({ slug: G.slug }).from(G).where(eq(G.id, x.t.pageId)) : [];
  const home = a ? await livePage(a.slug) : null;
  // Once version B was kept, its words moved to the page itself.
  return home && { ...home, words: x.t.kept === "b" ? home.page : x.b, test: x.t.endedAt ? null : { testId: x.t.id, side: "b" as Side } };
}

/** A file goes ahead of the answers. Only a form that asks for one takes it. */
export async function takeFormFile(slug: string, v: { name: string; bytes: Uint8Array }) {
  const f = await formAt(slug);
  if (!f || (f.page.kind === "page" && !showsForm(f.words.blocks)) || !f.words.form.fields.some((q) => q.kind === "file")) throw notFound("Page");
  return keepFormFile(f.org, f.page.id, v);
}

/** Somebody sent in a form. */
export async function submitPage(slug: string, raw: z.input<typeof submitInput>, affiliate: string | null = null, phone: boolean | null = null): Promise<AfterForm> {
  const v = submitInput.parse(raw);
  const f = await formAt(slug);
  if (!f || (f.page.kind === "page" && !showsForm(f.words.blocks))) throw notFound("Page");
  const { org, test } = f;
  // The answers, tag, list and owner are the page's own. Only the questions and what comes next follow the version.
  const page = { ...f.page, form: f.words.form };
  const errors: Record<string, string[]> = {};
  // Answers to questions they weren't asked don't count, whatever was sent.
  const asked = askedFields(page.form.fields, v.answers);
  for (const q of asked) {
    const bad = answerProblem(q, v.answers[q.id]);
    if (bad) errors[q.id] = [bad];
  }
  if (Object.keys(errors).length) throw invalid("Please check the highlighted questions.", errors);
  const said = (q: (typeof page.form.fields)[number]) => {
    const a = v.answers[q.id];
    return (Array.isArray(a) ? a.join(", ") : a ?? "").trim();
  };
  const own = (kind: string) => asked.filter((q) => q.kind === kind).map(said)[0] || null;
  const rest = asked.filter((q) => !RECORD_KINDS.includes(q.kind));
  const points = pointsFor(page.form.fields, v.answers);
  /** Whether they go on to the next place, or only get a thank-you. */
  const goesOn = sendsOn(page.form) && (page.form.minPoints == null || (points ?? 0) >= page.form.minPoints);
  const results = resultsOf(page.form);
  const got = points === null ? null : resultFor(results, points);
  const words = [page.form.thanksTitle, page.form.thanksBody, got?.title ?? "", got?.body ?? "", got?.button ?? ""];
  const saved: Saved = savedIn(words.join(" ")).length ? await publicSaved(org.id) : {};
  const result = got && fillSaved(got.title, saved).slice(0, 300);

  const ad = await fromAd(org.id, v.click, `/l/${page.slug}`, !!page.pixelId);

  const done = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const ctx = visitorCtx(tx, org.id);
    // Your own fields only take what fits them. Anything else is still in the answers.
    const fields = await fieldsIn(tx, org.id);
    const custom: Record<string, unknown> = {};
    for (const q of rest) {
      const to = q.saveTo && q.kind !== "file" ? fields.find((x) => x.key === q.saveTo) : null;
      const a = said(q);
      if (!to || !a) continue;
      // Your messages can use these words, so a web address a stranger typed is left out, the same as in names.
      if (to.type === "text") {
        const plain = plainName(a, 1000);
        if (plain) custom[to.key] = plain;
      } else if (to.type === "select" && to.options.includes(a)) custom[to.key] = a;
      else if (to.type === "number" && Number.isFinite(Number(a))) custom[to.key] = Number(a);
    }
    const site = own("website");
    const { prospect: p, isNew } = await intakeProspect(ctx, {
      name: own("name"), company: own("company"), email: own("email"), phone: own("phone"), city: own("city"),
      website: site && /^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(site) ? site.slice(0, 200) : null,
      timezone: v.timezone, source: `${page.kind === "form" ? "Form" : "Page"}: ${page.name}`.slice(0, 120), custom, affiliate, ad,
      consent: v.agreed && page.form.consent ? "express" : "inquiry",
      consentNote: v.agreed && page.form.consent ? `Ticked on ${page.name}: "${page.form.consent}"` : `Filled in ${page.name}`,
    });
    if (isNew && (page.listId || page.ownerId || page.createdBy)) await tx.update(outboundProspects).set({ listId: page.listId, ownerId: page.ownerId ?? page.createdBy }).where(eq(outboundProspects.id, p.id));
    const answers: (typeof S.$inferSelect)["answers"] = [];
    for (const q of asked) {
      if (q.kind !== "file") {
        const answer = said(q);
        if (answer) answers.push({ label: q.label, answer });
        continue;
      }
      const got = await attachFormFiles(tx, org.id, page.id, p.id, q, [v.answers[q.id] ?? []].flat());
      if (got.length) answers.push({ label: q.label, answer: got.map((x) => x.name).join(", "), files: got });
    }
    // Read again under the lock, so two answers at once can't undo each other's.
    const [now] = await tx.select({ id: outboundProspects.id, tags: outboundProspects.tags, custom: outboundProspects.custom }).from(outboundProspects).where(eq(outboundProspects.id, p.id)).for("update");
    const tags = { add: [page.tag, got && cleanTag(got.tag)].filter((t): t is string => !!t), remove: [] as string[] };
    if (points !== null) {
      // Filling it in again replaces what they got for it before, so nobody climbs by sending it ten times.
      const [before] = await tx.select({ points: S.points, result: S.result }).from(S).where(and(eq(S.pageId, page.id), eq(S.prospectId, p.id), isNotNull(S.points))).orderBy(desc(S.createdAt)).limit(1);
      const change = points - (before?.points ?? 0);
      if (change) await changeScore(ctx, p.id, change);
      // Another result this time: the tag of the one before goes, so nobody carries two.
      const named = (r: (typeof results)[number]) => fillSaved(r.title, saved).slice(0, 300);
      const old = before?.result ? results.find((r) => named(r) === before.result) : null;
      if (old && got && old.id !== got.id && cleanTag(old.tag) && !tags.add.includes(cleanTag(old.tag))) tags.remove.push(cleanTag(old.tag));
      // Only over nothing or an earlier result, never over what somebody on the team wrote there.
      const keep = result && now ? fields.find((x) => x.key === page.form.resultTo) : null;
      const was = keep && now.custom[keep.key];
      if (keep?.type === "text" && (!was || was === before?.result || results.some((r) => named(r) === was))) {
        const custom = { ...now.custom, [keep.key]: result };
        await tx.update(outboundProspects).set({ custom }).where(eq(outboundProspects.id, p.id));
        await detailsChanged(ctx, p.id, now, { custom });
      }
    }
    if (now) await changeTags(ctx, now, tags.add, tags.remove).catch(() => null);
    const [s] = await tx.insert(S).values({ organizationId: org.id, pageId: page.id, prospectId: p.id, answers, points, result, from: JSON.parse(JSON.stringify(v.from)), via: v.via, phone, isNew, ...(test ?? {}) }).returning({ id: S.id });
    await recordActivity(tx, { organizationId: org.id, userId: null }, p.id, { kind: "form", title: `Filled in ${page.name}`, detail: [...answers.map((a) => `${a.label}: ${a.answer}`), ...(points === null ? [] : [`Points: ${points}`]), ...(result ? [`Result: ${result}`] : [])].join("\n"), link: `/outbound/pages/${page.id}` });
    await ctx.emit({ type: "outbound.form", entityType: "outbound_prospect", entityId: p.id, payload: { formId: page.id, submissionId: s.id } });
    /** Where they go on to, or where the button under their result goes. */
    const pageId = goesOn && page.form.after === "page" ? page.form.nextPageId : got?.to === "page" ? got.toId : "";
    const bookId = goesOn && page.form.after === "book" ? page.form.bookingId : got?.to === "book" ? got.toId : "";
    const [next] = pageId ? await tx.select({ slug: G.slug }).from(G).where(and(eq(G.id, pageId), eq(G.organizationId, org.id), eq(G.live, true))) : [];
    const [book] = bookId ? await tx.select({ slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, bookId), eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true))) : [];
    return { p, isNew, next, book };
  });
  scheduleEventProcessing();
  const who = done.isNew ? page.ownerId ?? page.createdBy : done.p.ownerId ?? page.ownerId ?? page.createdBy;
  if (who) await notifyAboutProspect(org.id, done.p.id, who, "leads.edit", { type: "outbound.form", title: `${done.p.contactName ?? done.p.company} filled in ${page.name}`, body: `${result ? `Their result: ${result}. ` : ""}${normalizePhone(done.p.phone) ? "Call while they're still thinking about it." : "Open their record to answer them."}`, link: `/outbound/prospects/${done.p.id}` }).catch((e) => console.error(e));
  if (goesOn && page.form.after === "url" && page.form.url) return { go: page.form.url };
  const site = page.form.after === "report" ? own("website") : null;
  const report = site ? await visitorReport(org.id, done.p, site, done.isNew ? done.p.city : own("city")).catch((e) => (console.error("website report", e), null)) : null;
  if (report) return { go: report };
  // The booking page fills in what we know about a person. Only somebody we just met can be sent there known:
  // otherwise typing a stranger's email here would show that stranger's details. The link soon stops working, because
  // the record can fill up later with things this visitor never typed.
  const go = done.next ? `/l/${done.next.slug}` : done.book ? `/b/${done.book.slug}${done.isNew ? `?p=${signBrief("book-next", done.p.id)}` : ""}` : got?.to === "url" ? got.url : "";
  if (got && result) return { result: { title: result, body: fillSaved(got.body, saved), points: page.form.showPoints ? shownPoints(page.form.fields, v.answers) : null, button: go && got.button ? { label: fillSaved(got.button, saved), go } : null } };
  if (go) return { go };
  return { thanks: { title: fillSaved(page.form.thanksTitle, saved) || "Thanks, we got it", body: fillSaved(page.form.thanksBody, saved) } };
}
