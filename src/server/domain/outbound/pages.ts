import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { outboundBookingTypes, outboundImages, outboundPageDays, outboundPages, outboundProspects, outboundSubmissions } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { sniffType } from "@/server/integrations/storage";
import { signBrief } from "@/server/security/signed";
import { RECORD_KINDS, answerProblem, blockInput, formInput, pageProblem, showsForm, styleInput, type Block, type PageForm } from "@/lib/landing-pages";
import { normalizePhone } from "@/lib/phone";
import { slugify } from "@/lib/utils";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { notifyUser } from "../notifications";
import { agencyQuery, assertAgency, assertList, assertMember, liveAgency, recordActivity, visitorCtx } from "./gate";
import { changeTags, cleanTag, fieldsIn } from "./contacts";
import { intakeProspect, plainName } from "./intake";

const G = outboundPages;
const S = outboundSubmissions;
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
  const pics = [...new Set(blocks.flatMap((b) => ((b.type === "hero" || b.type === "image") && b.image ? [b.image] : [])))];
  if (pics.length && (await tx.select({ id: outboundImages.id }).from(outboundImages).where(and(eq(outboundImages.organizationId, organizationId), inArray(outboundImages.id, pics)))).length !== pics.length) throw notFound("Picture");
  const books = [...new Set([...blocks.flatMap((b) => (b.type === "booking" && b.bookingId ? [b.bookingId] : [])), ...(form.after === "book" && form.bookingId ? [form.bookingId] : [])])];
  if (books.length && (await tx.select({ id: outboundBookingTypes.id }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, organizationId), inArray(outboundBookingTypes.id, books)))).length !== books.length) throw notFound("Booking page");
  if (form.after === "page" && form.nextPageId && !(await tx.select({ id: G.id }).from(G).where(and(eq(G.organizationId, organizationId), eq(G.id, form.nextPageId)))).length) throw notFound("Next page");
}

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
      const problem = pageProblem(v);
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
    const problem = live ? pageProblem(p as { kind: "page"; blocks: Block[]; form: PageForm }) : null;
    if (problem) throw precondition(`${problem}.`);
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

/** Keeps a picture for a page. The browser shrinks it first; this checks that it really is a picture. */
export const addPageImage = defineCommand({
  name: "outbound.addPageImage",
  permission: "leads.edit",
  input: z.object({ dataUrl: z.string().max(2_800_000, "That picture is too big. Try a smaller one.") }),
  run: async ({ tx, actor }, { dataUrl }) => {
    await assertAgency(tx, actor);
    const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    const type = m ? sniffType(Buffer.from(m[1].slice(0, 64), "base64")) : null;
    if (!m || !type || !["image/png", "image/jpeg", "image/webp"].includes(type)) throw invalid("Choose a PNG, JPG or WebP picture.");
    // Pictures no page or course uses any more make room for new ones.
    await tx.execute(sql`delete from outbound_images i where i.organization_id = ${actor.organizationId} and i.created_at < now() - interval '1 day' and not exists (select 1 from outbound_pages p where p.organization_id = i.organization_id and p.blocks::text like '%' || i.id::text || '%') and not exists (select 1 from courses c where c.organization_id = i.organization_id and (c.cover_id = i.id or c.sections::text like '%' || i.id::text || '%'))`);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundImages).where(eq(outboundImages.organizationId, actor.organizationId));
    if (n >= 200) throw precondition("You have 200 pictures on your pages and courses. Take some off first.");
    const [r] = await tx.insert(outboundImages).values({ organizationId: actor.organizationId, type, data: m[1] }).returning({ id: outboundImages.id });
    return r;
  },
});

export async function pageImage(id: string) {
  const [i] = await systemDb().select({ type: outboundImages.type, data: outboundImages.data }).from(outboundImages).where(eq(outboundImages.id, id));
  return i ?? null;
}

// ---- Reading ----

const views = sql<number>`(select coalesce(sum(d.views), 0)::int from outbound_page_days d where d.page_id = "outbound_pages"."id")`;
const sentIn = sql<number>`(select count(*)::int from outbound_submissions s where s.page_id = "outbound_pages"."id")`;

export const listPages = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) =>
    tx.select({ id: G.id, kind: G.kind, name: G.name, slug: G.slug, live: G.live, blocks: G.blocks, views, sentIn }).from(G).where(eq(G.organizationId, actor.organizationId)).orderBy(desc(G.live), desc(G.createdAt)).limit(200),
  );

export const pageDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [page] = await tx.select().from(G).where(and(eq(G.id, id), eq(G.organizationId, actor.organizationId)));
    if (!page) throw notFound("Page");
    const [n] = await tx.select({ views, sentIn }).from(G).where(eq(G.id, id));
    const people = await tx
      .select({ id: S.id, prospectId: S.prospectId, company: outboundProspects.company, name: outboundProspects.contactName, answers: S.answers, from: S.from, isNew: S.isNew, createdAt: S.createdAt })
      .from(S)
      .leftJoin(outboundProspects, eq(outboundProspects.id, S.prospectId))
      .where(and(eq(S.pageId, id), eq(S.organizationId, actor.organizationId)))
      .orderBy(desc(S.createdAt))
      .limit(100);
    return { page, ...n, people };
  });

// ---- What visitors see ----

async function livePage(slug: string) {
  const db = systemDb() as unknown as Tx;
  const [page] = await db.select().from(G).where(and(eq(G.slug, slug), eq(G.live, true)));
  const org = page ? await liveAgency(db, page.organizationId) : null;
  return page && org ? { page, org } : null;
}

export async function publicPage(slug: string) {
  const f = await livePage(slug);
  if (!f) return null;
  const { page: p, org } = f;
  const ids = p.blocks.flatMap((b) => (b.type === "booking" && b.bookingId ? [b.bookingId] : []));
  const books = ids.length ? await systemDb().select({ id: outboundBookingTypes.id, slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true), inArray(outboundBookingTypes.id, ids))) : [];
  // The address people go to afterwards stays on the server until they've sent the form.
  const { fields, button, consent } = p.form;
  return { id: p.id, kind: p.kind as "page" | "form", name: p.name, slug: p.slug, blocks: p.blocks, form: { fields, button, consent }, style: p.style, listed: p.listed, description: p.description, pixelId: p.pixelId, books: Object.fromEntries(books.map((b) => [b.id, b.slug])) as Record<string, string>, org: { id: org.id, name: org.name, phone: org.phone, timezone: org.timezone, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl } };
}
export type PublicPage = NonNullable<Awaited<ReturnType<typeof publicPage>>>;

export async function countView(pageId: string, organizationId: string, timezone: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  await systemDb().insert(outboundPageDays).values({ organizationId, pageId, day, views: 1 }).onConflictDoUpdate({ target: [outboundPageDays.pageId, outboundPageDays.day], set: { views: sql`${outboundPageDays.views} + 1` } });
}

const tidy = (v: unknown) => plainName(typeof v === "string" ? v : "", 60) || undefined;
const submitInput = z.object({
  answers: z.record(z.string().max(12), z.union([z.string().max(5000), z.array(z.string().max(100)).max(30)])),
  agreed: z.boolean().default(false),
  timezone: z.string().max(60).optional(),
  from: z.object({ source: z.unknown().transform(tidy), medium: z.unknown().transform(tidy), campaign: z.unknown().transform(tidy) }).partial().default({}),
});

export type AfterForm = { thanks: { title: string; body: string } } | { go: string };

/** Somebody sent in a form. */
export async function submitPage(slug: string, raw: z.input<typeof submitInput>, affiliate: string | null = null): Promise<AfterForm> {
  const v = submitInput.parse(raw);
  const f = await livePage(slug);
  if (!f || (f.page.kind === "page" && !showsForm(f.page.blocks))) throw notFound("Page");
  const { page, org } = f;
  const errors: Record<string, string[]> = {};
  for (const q of page.form.fields) {
    const bad = answerProblem(q, v.answers[q.id]);
    if (bad) errors[q.id] = [bad];
  }
  if (Object.keys(errors).length) throw invalid("Please check the highlighted questions.", errors);
  const said = (q: (typeof page.form.fields)[number]) => {
    const a = v.answers[q.id];
    return (Array.isArray(a) ? a.join(", ") : a ?? "").trim();
  };
  const own = (kind: string) => page.form.fields.filter((q) => q.kind === kind).map(said)[0] || null;
  const rest = page.form.fields.filter((q) => !RECORD_KINDS.includes(q.kind));

  const done = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const ctx = visitorCtx(tx, org.id);
    // Your own fields only take what fits them. Anything else is still in the answers.
    const fields = await fieldsIn(tx, org.id);
    const custom: Record<string, unknown> = {};
    for (const q of rest) {
      const to = q.saveTo ? fields.find((x) => x.key === q.saveTo) : null;
      const a = said(q);
      if (!to || !a) continue;
      if (to.type === "text" || (to.type === "select" && to.options.includes(a))) custom[to.key] = a.slice(0, 1000);
      else if (to.type === "number" && Number.isFinite(Number(a))) custom[to.key] = Number(a);
    }
    const site = own("website");
    const { prospect: p, isNew } = await intakeProspect(ctx, {
      name: own("name"), company: own("company"), email: own("email"), phone: own("phone"), city: own("city"),
      website: site && /^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(site) ? site.slice(0, 200) : null,
      timezone: v.timezone, source: `${page.kind === "form" ? "Form" : "Page"}: ${page.name}`.slice(0, 120), custom, affiliate,
      consent: v.agreed && page.form.consent ? "express" : "inquiry",
      consentNote: v.agreed && page.form.consent ? `Ticked on ${page.name}: "${page.form.consent}"` : `Filled in ${page.name}`,
    });
    if (isNew && (page.listId || page.ownerId || page.createdBy)) await tx.update(outboundProspects).set({ listId: page.listId, ownerId: page.ownerId ?? page.createdBy }).where(eq(outboundProspects.id, p.id));
    if (page.tag) await changeTags(ctx, p, [page.tag]).catch(() => null);
    const answers = page.form.fields.map((q) => ({ label: q.label, answer: said(q) })).filter((a) => a.answer);
    const [s] = await tx.insert(S).values({ organizationId: org.id, pageId: page.id, prospectId: p.id, answers, from: JSON.parse(JSON.stringify(v.from)), isNew }).returning({ id: S.id });
    await recordActivity(tx, { organizationId: org.id, userId: null }, p.id, { kind: "form", title: `Filled in ${page.name}`, detail: answers.map((a) => `${a.label}: ${a.answer}`).join("\n"), link: `/outbound/pages/${page.id}` });
    await ctx.emit({ type: "outbound.form", entityType: "outbound_prospect", entityId: p.id, payload: { formId: page.id, submissionId: s.id } });
    const [next] = page.form.after === "page" && page.form.nextPageId ? await tx.select({ slug: G.slug }).from(G).where(and(eq(G.id, page.form.nextPageId), eq(G.organizationId, org.id), eq(G.live, true))) : [];
    const [book] = page.form.after === "book" && page.form.bookingId ? await tx.select({ slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, page.form.bookingId), eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true))) : [];
    return { p, isNew, next, book };
  });
  scheduleEventProcessing();
  const who = done.isNew ? page.ownerId ?? page.createdBy : done.p.ownerId ?? page.ownerId ?? page.createdBy;
  if (who) await notifyUser(org.id, who, { type: "outbound.form", title: `${done.p.contactName ?? done.p.company} filled in ${page.name}`, body: normalizePhone(done.p.phone) ? "Call while they're still thinking about it." : "Open their record to answer them.", link: `/outbound/prospects/${done.p.id}` }).catch((e) => console.error(e));
  if (page.form.after === "url" && page.form.url) return { go: page.form.url };
  if (done.next) return { go: `/l/${done.next.slug}` };
  // The booking page fills in what we know about a person. Only somebody we just met can be sent there known:
  // otherwise typing a stranger's email here would show that stranger's details. The link soon stops working, because
  // the record can fill up later with things this visitor never typed.
  if (done.book) return { go: `/b/${done.book.slug}${done.isNew ? `?p=${signBrief("book-next", done.p.id)}` : ""}` };
  return { thanks: { title: page.form.thanksTitle || "Thanks, we got it", body: page.form.thanksBody } };
}
