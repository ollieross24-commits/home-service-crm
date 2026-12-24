import "server-only";
import { z } from "zod";
import { and, asc, count, desc, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, jobs, organizations, reviewRequests, tasks, user } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { rateLimit } from "@/server/security/rate-limit";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { renderTemplate } from "@/lib/automation-recipes";
import { ASK_EMAIL, ASK_SUBJECT, ASK_TEXT, MAX_QUOTE, WALL_SIZE, cleanQuote, isGood, shortName, summarize } from "@/lib/reviews";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { webUrl } from "../_core/schemas";
import { sendSms } from "../inbox";
import { unsubscribeUrl } from "../marketing";
import { notifyMembersWithPermission } from "../notifications";
import { plainName } from "../outbound/intake";

/** Nobody is asked twice in this many days unless the owner says so. */
export const ASK_AGAIN_DAYS = 180;
const TOKEN = /^[A-Za-z0-9_-]{12,24}$/;
const newToken = () => generateToken(12);
export const rateUrl = (token: string) => `${appUrl()}/rate/${token}`;
export const shareUrl = (slug: string) => `${appUrl()}/rate/at/${slug}`;

// ---------- For the automation ----------

/** The rating link for a finished job. One per job, however many steps the automation has. */
export async function reviewLinkForJob(organizationId: string, jobId: string, customerId: string | null) {
  const db = systemDb();
  await db.insert(reviewRequests).values({ organizationId, jobId, customerId, token: newToken(), source: "automation", sentAt: new Date() }).onConflictDoNothing();
  const [r] = await db.select().from(reviewRequests).where(and(eq(reviewRequests.organizationId, organizationId), eq(reviewRequests.jobId, jobId)));
  return { url: rateUrl(r.token), answered: r.rating !== null };
}

// ---------- The public page ----------

const publicOrg = { id: organizations.id, name: organizations.name, slug: organizations.slug, phone: organizations.phone, settings: organizations.settings, hasLogo: sql<boolean>`${organizations.logoData} is not null`, updatedAt: organizations.updatedAt };

export async function getRating(token: string) {
  if (!TOKEN.test(token)) return null;
  const db = systemDb();
  const [r] = await db
    .select({ r: reviewRequests, org: publicOrg, firstName: customers.firstName, lastName: customers.lastName })
    .from(reviewRequests)
    .innerJoin(organizations, eq(organizations.id, reviewRequests.organizationId))
    .leftJoin(customers, eq(customers.id, reviewRequests.customerId))
    .where(and(eq(reviewRequests.token, token), isNull(organizations.deletedAt)));
  return r ?? null;
}

export async function getRatingShop(slug: string) {
  const [org] = await systemDb().select(publicOrg).from(organizations).where(and(eq(organizations.slug, slug), isNull(organizations.deletedAt)));
  return org ?? null;
}

const stars = z.number().int().min(1).max(5);

/** Someone tapped a star. They can change their mind until they've sent a note or the team has dealt with it. */
export async function rate(token: string, rawRating: number, opts: { ip?: string | null } = {}) {
  const rating = stars.parse(rawRating);
  if (opts.ip && !(await rateLimit(`rate:${opts.ip}`, 40, 3600))) throw precondition("Too many tries. Please wait a few minutes.");
  const row = await getRating(token);
  if (!row) throw notFound("Rating page");
  if (row.r.comment || row.r.handledAt) return { rating: row.r.rating };
  const was = row.r.rating;
  // Words the business picked were picked next to the old stars, so it has to look again.
  await systemDb().update(reviewRequests).set({ rating, answeredAt: row.r.answeredAt ?? new Date(), openedAt: row.r.openedAt ?? new Date(), ...(was !== rating ? { shownAt: null } : {}) }).where(eq(reviewRequests.id, row.r.id));
  if (!isGood(rating) && (was === null || isGood(was))) await alertLow(row.r.id);
  return { rating };
}

/** From the shared link or QR code: there's no request yet, so make one. */
export async function rateFromLink(slug: string, rawRating: number, opts: { ip?: string | null } = {}) {
  const rating = stars.parse(rawRating);
  const org = await getRatingShop(slug);
  if (!org) throw notFound("Rating page");
  if (!(await rateLimit(`rate-new:${org.id}:${opts.ip ?? "?"}`, 8, 3600)) || !(await rateLimit(`rate-new:${org.id}`, 120, 3600))) throw precondition("Too many ratings from here. Please try again later.");
  const token = newToken();
  const now = new Date();
  const [r] = await systemDb().insert(reviewRequests).values({ organizationId: org.id, token, source: "link", rating, openedAt: now, answeredAt: now }).returning({ id: reviewRequests.id });
  if (!isGood(rating)) await alertLow(r.id);
  return { token };
}

const noteInput = z.object({ comment: z.string().trim().min(2, "Tell us a little about what happened").max(2000), wantsContact: z.boolean().default(false), name: z.string().trim().max(80).default(""), contact: z.string().trim().max(120).default("") });

/** What went wrong, in their words. Goes to the business only. */
export async function leaveNote(token: string, raw: z.input<typeof noteInput>, opts: { ip?: string | null } = {}) {
  const v = noteInput.parse(raw);
  if (opts.ip && !(await rateLimit(`rate-note:${opts.ip}`, 10, 3600))) throw precondition("Too many tries. Please wait a few minutes.");
  const row = await getRating(token);
  if (!row) throw notFound("Rating page");
  if (row.r.rating === null) throw precondition("Pick a star first.");
  if (row.r.comment) return;
  const [saved] = await systemDb().update(reviewRequests).set({ comment: v.comment, wantsContact: v.wantsContact, ...(row.r.source === "link" ? { name: v.name || null, contact: v.contact || null } : {}) }).where(and(eq(reviewRequests.id, row.r.id), isNull(reviewRequests.comment))).returning({ id: reviewRequests.id });
  if (!saved) return;
  const who = await whoIs(row.r.id);
  await systemDb().update(tasks).set({ description: `They said: ${v.comment}${v.wantsContact ? `\n\nThey asked you to get in touch${v.contact ? `: ${v.contact}` : "."}` : ""}` }).where(and(eq(tasks.organizationId, row.r.organizationId), eq(tasks.sourceKey, `review:${row.r.id}`)));
  await notifyMembersWithPermission(row.r.organizationId, "marketing.manage", { type: "review.low", title: `${who} told you what went wrong`, body: v.comment.slice(0, 300), link: "/reviews" });
}

// ---------- Words for the business's own website ----------

const wordsInput = z.object({
  quote: z.string().max(5000).transform(cleanQuote).pipe(z.string().min(5, "Write a few words").max(MAX_QUOTE, `Keep it under ${MAX_QUOTE} characters`)),
  name: z.string().max(200).transform((s) => plainName(s, 60)).pipe(z.string().min(1, "Enter the name to show")),
});

/**
 * A happy customer's words, sent with a clear yes to showing them. Kept exactly as sent: the business can show them or
 * not, but never change them. Nothing shows until the business picks it.
 */
export async function leaveWords(token: string, raw: z.input<typeof wordsInput>, opts: { ip?: string | null } = {}) {
  const parsed = wordsInput.safeParse(raw);
  if (!parsed.success) throw invalid("Please check what you wrote.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  if (opts.ip && !(await rateLimit(`rate-words:${opts.ip}`, 10, 3600))) throw precondition("Too many tries. Please wait a few minutes.");
  const row = await getRating(token);
  if (!row || !row.org.settings.reviews?.wall?.on) throw notFound("Rating page");
  if (row.r.rating === null || !isGood(row.r.rating)) throw precondition("Pick a star first.");
  const [saved] = await systemDb().update(reviewRequests).set({ quote: parsed.data.quote, quoteName: parsed.data.name, quoteAt: new Date(), shownAt: null }).where(and(eq(reviewRequests.id, row.r.id), isNull(reviewRequests.quote))).returning({ id: reviewRequests.id });
  if (!saved) throw conflict("You already sent something. Take it back first to write it again.");
  // Taking it back and sending it again doesn't alert the business every time.
  if (await rateLimit(`rate-words-alert:${row.r.id}`, 1, 86_400)) await notifyMembersWithPermission(row.r.organizationId, "marketing.manage", { type: "review.words", title: `${parsed.data.name} wrote something for your website`, body: parsed.data.quote.slice(0, 300), link: "/reviews?show=words" });
  return parsed.data;
}

/** The customer changed their mind. Always possible, also after the business switched the website part off. */
export async function takeBackWords(token: string) {
  const row = await getRating(token);
  if (!row) throw notFound("Rating page");
  await systemDb().update(reviewRequests).set({ quote: null, quoteName: null, quoteAt: null, shownAt: null }).where(eq(reviewRequests.id, row.r.id));
}

export type Wall = { name: string; dark: boolean; average: number; total: number; rows: { id: string; rating: number; quote: string; name: string; at: Date }[] };

/**
 * What the business's website shows, or null when it's off. The average is of every rating, not only the ones picked,
 * so a page of kind words can't make a business look better rated than it is.
 */
export async function publicWall(slug: unknown): Promise<Wall | null> {
  if (typeof slug !== "string" || !slug || slug.length > 100) return null;
  const db = systemDb();
  const [org] = await db.select({ id: organizations.id, name: organizations.name, settings: organizations.settings }).from(organizations).where(and(eq(organizations.slug, slug), isNull(organizations.deletedAt), isNull(organizations.suspendedAt)));
  const wall = org?.settings.reviews?.wall;
  if (!org || !wall?.on) return null;
  const rows = await db
    .select({ id: reviewRequests.id, rating: reviewRequests.rating, quote: reviewRequests.quote, name: reviewRequests.quoteName, at: reviewRequests.quoteAt })
    .from(reviewRequests)
    .where(and(eq(reviewRequests.organizationId, org.id), isNotNull(reviewRequests.shownAt), isNotNull(reviewRequests.quote), isNotNull(reviewRequests.rating)))
    .orderBy(desc(reviewRequests.shownAt))
    .limit(WALL_SIZE);
  const [all] = await db.select({ total: count(), average: sql<number>`coalesce(round(avg(${reviewRequests.rating}), 1), 0)::float` }).from(reviewRequests).where(and(eq(reviewRequests.organizationId, org.id), isNotNull(reviewRequests.rating)));
  return { name: org.name, dark: !!wall.dark, average: all.average, total: all.total, rows: rows.map((r) => ({ id: r.id, rating: r.rating!, quote: r.quote!, name: r.name ?? "", at: r.at! })) };
}

/** What the name box starts with. */
export const wordsName = (r: { firstName: string | null; lastName: string | null }) => shortName(r.firstName, r.lastName);

/** Counts the tap on "Google" and says where to go. */
export async function googleLinkFor(token: string) {
  const row = await getRating(token);
  const url = row?.org.settings.googleReviewUrl;
  if (!row || !url) return null;
  if (!row.r.googleAt) await systemDb().update(reviewRequests).set({ googleAt: new Date() }).where(eq(reviewRequests.id, row.r.id));
  return url;
}

async function whoIs(id: string) {
  const [r] = await systemDb().select({ typed: reviewRequests.name, name: customers.displayName }).from(reviewRequests).leftJoin(customers, eq(customers.id, reviewRequests.customerId)).where(eq(reviewRequests.id, id));
  return r?.name ?? r?.typed ?? "A customer";
}

/** Below 4 stars: tell the people who can fix it, and leave a to-do so it isn't forgotten. */
async function alertLow(id: string) {
  const db = systemDb();
  const [r] = await db.select().from(reviewRequests).where(eq(reviewRequests.id, id));
  const who = await whoIs(id);
  const title = `${who} gave you ${r.rating} ${r.rating === 1 ? "star" : "stars"}`;
  const [added] = await db
    .insert(tasks)
    .values({ organizationId: r.organizationId, title: `Make it right with ${who}`, description: title, dueAt: new Date(Date.now() + 86_400_000), entityType: r.customerId ? "customer" : null, entityId: r.customerId, sourceKey: `review:${id}` })
    .onConflictDoNothing()
    .returning({ id: tasks.id });
  // Tapping back and forth between stars alerts once.
  if (!added) return;
  await notifyMembersWithPermission(r.organizationId, "marketing.manage", { type: "review.low", title, body: "They're being asked what went wrong.", link: "/reviews" });
}

// ---------- In the app ----------

export async function reviewOverview(actor: Actor, opts: { show?: "all" | "low" | "waiting" | "words" } = {}) {
  return query(actor, "marketing.view", async (tx) => {
    const mine = eq(reviewRequests.organizationId, actor.organizationId);
    const [org] = await tx.select({ slug: organizations.slug, name: organizations.name, settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const byStar = await tx.select({ rating: sql<number>`${reviewRequests.rating}`, count: count() }).from(reviewRequests).where(and(mine, isNotNull(reviewRequests.rating))).groupBy(reviewRequests.rating);
    const [sent] = await tx
      .select({ asked: sql<number>`count(*) filter (where ${reviewRequests.source} <> 'link')::int`, answered: sql<number>`count(*) filter (where ${reviewRequests.source} <> 'link' and ${reviewRequests.rating} is not null)::int`, google: sql<number>`count(*) filter (where ${reviewRequests.googleAt} is not null)::int`, open: sql<number>`count(*) filter (where ${reviewRequests.rating} < 4 and ${reviewRequests.handledAt} is null)::int`, words: sql<number>`count(*) filter (where ${reviewRequests.quote} is not null and ${reviewRequests.shownAt} is null)::int` })
      .from(reviewRequests)
      .where(mine);
    const show = opts.show ?? "all";
    const rows = await tx
      .select({ r: reviewRequests, customer: customers.displayName, jobNumber: jobs.number, handledByName: user.name })
      .from(reviewRequests)
      .leftJoin(customers, eq(customers.id, reviewRequests.customerId))
      .leftJoin(jobs, eq(jobs.id, reviewRequests.jobId))
      .leftJoin(user, eq(user.id, reviewRequests.handledBy))
      .where(and(mine, show === "waiting" ? isNull(reviewRequests.rating) : isNotNull(reviewRequests.rating), show === "low" ? lt(reviewRequests.rating, 4) : show === "words" ? isNotNull(reviewRequests.quote) : undefined))
      .orderBy(show === "low" ? asc(sql`${reviewRequests.handledAt} is not null`) : sql`1`, desc(sql`coalesce(${reviewRequests.answeredAt}, ${reviewRequests.createdAt})`))
      .limit(100);
    return { org, summary: summarize(byStar.map((b) => ({ rating: Number(b.rating), count: Number(b.count) }))), sent, rows };
  });
}

export const saveReviewSettings = defineCommand({
  name: "reviews.settings",
  permission: "settings.manage",
  input: z.object({ googleReviewUrl: z.union([webUrl(), z.literal("")]), starsFirst: z.boolean() }),
  run: async ({ tx, actor }, v) => {
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx.update(organizations).set({ settings: { ...(cur?.settings ?? {}), googleReviewUrl: v.googleReviewUrl || undefined, reviews: { ...cur?.settings.reviews, starsFirst: v.starsFirst } } }).where(eq(organizations.id, actor.organizationId));
  },
});

export const saveWall = defineCommand({
  name: "reviews.wall",
  permission: "settings.manage",
  input: z.object({ on: z.boolean(), dark: z.boolean() }),
  run: async ({ tx, actor }, wall) => {
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId)).for("update");
    await tx.update(organizations).set({ settings: { ...(cur?.settings ?? {}), reviews: { ...cur?.settings.reviews, wall } } }).where(eq(organizations.id, actor.organizationId));
  },
});

/** Puts somebody's words on the website, or takes them off. `quoteAt` is the version the business was looking at. */
export const showWords = defineCommand({
  name: "reviews.show",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid(), show: z.boolean(), quoteAt: z.iso.datetime() }),
  run: async ({ tx, actor }, v) => {
    const mine = and(eq(reviewRequests.id, v.id), eq(reviewRequests.organizationId, actor.organizationId));
    const [r] = await tx.select().from(reviewRequests).where(mine).for("update");
    if (!r) throw notFound("Review");
    if (!v.show) return void (await tx.update(reviewRequests).set({ shownAt: null }).where(mine));
    if (!r.quote || r.quoteAt?.getTime() !== new Date(v.quoteAt).getTime()) throw conflict("They changed or took back what they wrote. Reload the page to see it.");
    await tx.update(reviewRequests).set({ shownAt: r.shownAt ?? new Date() }).where(mine);
  },
});

export const markHandled = defineCommand({
  name: "reviews.handled",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid(), handled: z.boolean() }),
  run: async ({ tx, actor }, v) => {
    const [r] = await tx
      .update(reviewRequests)
      .set({ handledAt: v.handled ? new Date() : null, handledBy: v.handled ? actor.userId : null })
      .where(and(eq(reviewRequests.id, v.id), eq(reviewRequests.organizationId, actor.organizationId)))
      .returning({ id: reviewRequests.id });
    if (!r) throw notFound("Rating");
    if (v.handled) await tx.update(tasks).set({ completedAt: new Date() }).where(and(eq(tasks.organizationId, actor.organizationId), eq(tasks.sourceKey, `review:${v.id}`)));
  },
});

const askInput = z.object({ customerId: z.uuid(), channel: z.enum(["sms", "email"]), again: z.boolean().default(false) });

const recordAsk = defineCommand({
  name: "reviews.ask",
  permission: "marketing.send",
  input: askInput,
  run: async ({ tx, actor }, v) => {
    const [c] = await tx.select().from(customers).where(and(eq(customers.id, v.customerId), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)));
    if (!c) throw notFound("Customer");
    if (v.channel === "sms" && !c.phone) throw invalid(`${c.displayName} has no mobile number`);
    if (v.channel === "email" && !c.email) throw invalid(`${c.displayName} has no email address`);
    if (v.channel === "sms" ? !c.smsOptIn : !c.emailOptIn) throw precondition(`${c.displayName} has opted out of ${v.channel === "sms" ? "texts" : "emails"}.`);
    if (!v.again) {
      const [recent] = await tx.select({ id: reviewRequests.id }).from(reviewRequests).where(and(eq(reviewRequests.customerId, c.id), eq(reviewRequests.organizationId, actor.organizationId), gt(reviewRequests.createdAt, new Date(Date.now() - ASK_AGAIN_DAYS * 86_400_000)))).limit(1);
      if (recent) throw conflict(`${c.displayName} was already asked in the last 6 months.`);
    }
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const [r] = await tx.insert(reviewRequests).values({ organizationId: actor.organizationId, customerId: c.id, token: newToken(), source: "manual", channel: v.channel }).returning();
    return { id: r.id, token: r.token, customer: { id: c.id, email: c.email, firstName: c.firstName ?? c.displayName.split(" ")[0] }, org };
  },
});

/** Asks one customer now. If it can't be delivered the ask isn't kept, so trying again later works. */
export async function askForReview(actor: Actor, raw: z.input<typeof askInput>) {
  const { id, token, customer, org } = await recordAsk.orThrow(actor, raw);
  const vars = { first_name: customer.firstName, company: org.name, review_link: rateUrl(token) };
  let error: string | null = null;
  if (raw.channel === "sms") {
    const r = await sendSms(actor, { customerId: customer.id, body: `${renderTemplate(ASK_TEXT, vars)} Reply STOP to opt out.`, category: "review_request" });
    error = !r.ok ? r.error.message : r.data.status === "sent" || r.data.status === "queued" ? null : (r.data.error ?? "The text couldn't be sent");
  } else {
    const subject = renderTemplate(ASK_SUBJECT, vars);
    const body = renderTemplate(ASK_EMAIL, vars);
    const m = await sendEmail({
      organizationId: org.id,
      to: customer.email!,
      subject,
      category: "review_request",
      entityType: "customer",
      entityId: customer.id,
      text: body,
      html: emailLayout({
        businessName: org.name,
        heading: subject,
        bodyHtml: `<p>Hi ${escapeHtml(customer.firstName)},</p><p>Thanks for choosing ${escapeHtml(org.name)}. It takes one tap to tell us how we did.</p><p style="color:#888;font-size:12px">You're receiving this because you're a customer of ${escapeHtml(org.name)}. <a href="${unsubscribeUrl(customer.id, "email")}">Unsubscribe</a></p>`,
        action: { label: "Rate your visit", url: vars.review_link },
      }),
    });
    error = m.status === "sent" ? null : (m.error ?? "Email isn't connected yet");
  }
  const db = systemDb();
  if (error) {
    await db.delete(reviewRequests).where(eq(reviewRequests.id, id));
    throw precondition(error);
  }
  await db.update(reviewRequests).set({ sentAt: new Date() }).where(eq(reviewRequests.id, id));
  return { id };
}

/** A text back to someone who rated you. Goes into the inbox like any other. */
export async function replyToReview(actor: Actor, id: string, body: string) {
  const customerId = await query(actor, "marketing.view", async (tx) => (await tx.select({ c: reviewRequests.customerId }).from(reviewRequests).where(and(eq(reviewRequests.id, id), eq(reviewRequests.organizationId, actor.organizationId))))[0]?.c);
  if (!customerId) throw notFound("Customer");
  const r = await sendSms(actor, { customerId, body, category: "review_reply" });
  if (!r.ok) throw precondition(r.error.message);
  if (r.data.status !== "sent" && r.data.status !== "queued") throw precondition(r.data.error ?? "The text couldn't be sent");
}
