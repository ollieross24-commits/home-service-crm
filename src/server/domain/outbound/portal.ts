import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { courseMembers, courses, files, invoices, organizations, outboundActivity, outboundBookings, outboundFileRequests, outboundMessages, outboundOrders, outboundPayRequests, outboundPeople, outboundProposals, outboundProspects, outboundSubscriptions, user } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { sniffType, storage } from "@/server/integrations/storage";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { longId, readSignedId } from "@/server/security/signed";
import { rateLimit } from "@/server/security/rate-limit";
import { appUrl } from "@/lib/app-url";
import { MEET_HOW, type MeetHow } from "@/lib/booking-slots";
import { formatInTz } from "@/lib/dates";
import { escapeHtml } from "@/lib/html";
import { isExpired } from "@/lib/proposals";
import { SEND_LIMIT } from "@/lib/file-requests";
import { FILE_EXT, LINK_TYPES, safeFileName } from "@/lib/shared-files";
import type { Actor } from "../_core/actor";
import { defineCommand } from "../_core/command";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { learnUrl } from "../courses";
import { invoicePublicUrl } from "../invoices";
import { notifyAboutProspect } from "../notifications";
import { FROM_CLIENT, PROSPECT_FILE } from "./files";
import { openRequests } from "./file-requests";
import { assertAgency, getProspect, isLiveAgency, liveAgency, recordActivity, visitorCtx, type Prospect } from "./gate";
import { manageUrl } from "./bookings";
import { buyerEmail, orderUrl } from "./orders";
import { payUrl } from "./pay-links";
import { portalMark, portalPurpose, portalUrl } from "./portal-links";
import { proposalUrl } from "./proposals";

/**
 * One private page for a client: what they were sent, what they pay for, when we meet, and the files shared with them.
 * Whoever has the link can open it, so it only lists things that went to this client already, or that somebody put
 * there on purpose. Drafts, notes, scores and what's only on the team's side never leave the server.
 */
const P = outboundProspects;
const O = outboundOrders;
const F = files;
type Org = typeof organizations.$inferSelect;

export const portalFace = (o: Org) => ({ name: o.name, slug: o.slug, phone: o.phone, email: o.email, logoUrl: o.logoData ? `/api/logo/${o.id}` : o.logoUrl, accent: o.branding?.primaryColor ?? null });

const db = () => systemDb() as unknown as Tx;

/** The client behind a link. `gone` when it was a real link once: replaced since, or the page was turned off. */
export async function behind(token: string): Promise<{ org: Org; p: Prospect; gone: boolean } | null> {
  const id = longId(String(token).split(".")[0] ?? "");
  if (!id) return null;
  const [p] = await db().select().from(P).where(eq(P.id, id));
  if (!p) return null;
  const now = readSignedId(portalPurpose(p.portalKey), token) === p.id;
  let before = false;
  for (let k = p.portalKey - 1; k > 0 && k > p.portalKey - 50 && !now && !before; k--) before = readSignedId(portalPurpose(k), token) === p.id;
  if (!now && !before) return null;
  const org = await liveAgency(db(), p.organizationId);
  return org ? { org, p, gone: !now || p.portalOff } : null;
}

/** Addresses that belong to this client, as far as the team is concerned. */
async function addressesOf(tx: Tx, p: Prospect): Promise<string[]> {
  const others = await tx.select({ email: outboundPeople.email }).from(outboundPeople).where(and(eq(outboundPeople.organizationId, p.organizationId), eq(outboundPeople.prospectId, p.id)));
  return [...new Set([p.unchecked.includes("email") ? null : p.email, ...others.map((o) => o.email)].flatMap((e) => (e ? [e.trim().toLowerCase()] : [])))];
}

const RECEIPTS = 24;
const SENT_SHOWN = 30;
/** A bill waits quietly until its day is this close. */
const SOON_DAYS = 14;

export async function clientPage(token: string, now = new Date()) {
  const f = await behind(token);
  if (!f) return null;
  const { org, p } = f;
  if (f.gone) return { gone: true as const, /** Off for good, so there is no link to ask for. */ off: p.portalOff, org: portalFace(org) };
  const tx = db();
  const today = formatInTz(now, org.timezone, "yyyy-MM-dd");
  const soon = formatInTz(new Date(now.getTime() + SOON_DAYS * 86400_000), org.timezone, "yyyy-MM-dd");
  const theirs = (t: { organizationId: AnyPgColumn; prospectId: AnyPgColumn }) => and(eq(t.organizationId, org.id), eq(t.prospectId, p.id));
  const known = await addressesOf(tx, p);
  // An order can hang on this client because of a phone number somebody typed. It shows only with one of their own
  // addresses on it, or when it paid for something the team asked them for.
  const ownOrder = or(known.length ? inArray(sql`lower(${O.email})`, known) : undefined, isNotNull(O.requestId)) ?? sql`false`;

  const [proposals, requests, orders, plans, meetings, places, shared, asked, sent, [owner]] = await Promise.all([
    tx
      .select({ id: outboundProposals.id, title: outboundProposals.title, status: outboundProposals.status, validUntil: outboundProposals.validUntil, closedAt: outboundProposals.closedAt, sentAt: outboundProposals.sentAt, signed: outboundProposals.signed, inv: { number: invoices.number, status: invoices.status, total: invoices.totalCents, paid: invoices.amountPaidCents, back: invoices.amountRefundedCents, due: invoices.dueDate, token: invoices.publicToken } })
      .from(outboundProposals)
      .leftJoin(invoices, and(eq(invoices.id, outboundProposals.invoiceId), eq(invoices.organizationId, org.id)))
      .where(and(theirs(outboundProposals), inArray(outboundProposals.status, ["sent", "signed", "declined"]), isNotNull(outboundProposals.sentAt)))
      .orderBy(desc(outboundProposals.sentAt))
      .limit(50),
    // Paid ones show as their receipt.
    tx.select({ id: outboundPayRequests.id, what: outboundPayRequests.what, totalCents: outboundPayRequests.totalCents, currency: outboundPayRequests.currency }).from(outboundPayRequests).where(and(theirs(outboundPayRequests), eq(outboundPayRequests.status, "open"), or(isNotNull(outboundPayRequests.sentAt), isNotNull(outboundPayRequests.openedAt)))).orderBy(desc(outboundPayRequests.createdAt)).limit(50),
    tx
      .select({ id: O.id, number: O.number, lines: O.lines, totalCents: O.totalCents, currency: O.currency, paidAt: O.paidAt, back: invoices.amountRefundedCents })
      .from(O)
      .leftJoin(invoices, and(eq(invoices.id, O.invoiceId), eq(invoices.organizationId, org.id)))
      .where(and(theirs(O), eq(O.status, "paid"), ownOrder))
      .orderBy(desc(O.paidAt))
      .limit(RECEIPTS + 1),
    tx
      .select({ s: outboundSubscriptions })
      .from(outboundSubscriptions)
      .innerJoin(O, and(eq(O.id, outboundSubscriptions.orderId), eq(O.organizationId, org.id)))
      .where(and(theirs(outboundSubscriptions), ne(outboundSubscriptions.status, "ended"), ownOrder))
      .orderBy(asc(outboundSubscriptions.createdAt))
      .limit(50),
    tx
      .select({ id: outboundBookings.id, title: outboundBookings.title, startsAt: outboundBookings.startsAt, how: outboundBookings.how, tz: outboundBookings.guestTimezone })
      .from(outboundBookings)
      .where(and(theirs(outboundBookings), isNull(outboundBookings.withId), eq(outboundBookings.status, "booked"), gt(outboundBookings.endsAt, now)))
      .orderBy(asc(outboundBookings.startsAt))
      .limit(50),
    // Someone taking a course inside their own Squall account finds it there.
    known.length
      ? tx
          .select({ m: courseMembers, title: courses.title })
          .from(courseMembers)
          .innerJoin(courses, and(eq(courses.id, courseMembers.courseId), eq(courses.organizationId, org.id), eq(courses.live, true)))
          .where(and(theirs(courseMembers), isNull(courseMembers.endedAt), isNull(courseMembers.userId), inArray(sql`lower(${courseMembers.email})`, known)))
          .orderBy(desc(courseMembers.joinedAt))
          .limit(50)
      : [],
    tx.select({ id: F.id, name: F.filename, type: F.contentType, bytes: F.sizeBytes, at: F.sharedAt }).from(F).where(sharedWith(p)).orderBy(desc(F.sharedAt)).limit(100),
    openRequests(tx, org.id, p.id),
    // Names only. What came in through this page doesn't go out through it again.
    tx.select({ id: F.id, name: F.filename, what: F.caption, at: F.createdAt }).from(F).where(and(eq(F.organizationId, org.id), eq(F.entityType, PROSPECT_FILE), eq(F.entityId, p.id), eq(F.kind, FROM_CLIENT), isNull(F.sharedAt), isNull(F.deletedAt))).orderBy(desc(F.createdAt)).limit(SENT_SHOWN),
    p.ownerId ? tx.select({ name: user.name }).from(user).where(eq(user.id, p.ownerId)) : [],
  ]);

  const paidOff = (s: typeof outboundSubscriptions.$inferSelect) => s.payments !== null && s.paidCount >= s.payments;
  return {
    gone: false as const,
    org: portalFace(org),
    company: p.company,
    contact: owner?.name ?? null,
    timezone: org.timezone,
    proposals: proposals.map((x) => ({ url: proposalUrl(x.id), title: x.title, state: isExpired(x, today) ? ("expired" as const) : (x.status as "sent" | "signed" | "declined"), validUntil: x.validUntil, closedAt: x.closedAt, sentAt: x.sentAt })),
    bills: proposals.flatMap((x) => {
      const i = x.inv;
      if (x.status !== "signed" || !i || i.status === "draft" || i.status === "void") return [];
      const left = Math.max(0, i.total - i.paid);
      // What was agreed to be paid at signing is paid on the proposal's own page. The rest on the invoice.
      const nowDue = Math.min(left, Math.max(0, (x.signed?.dueCents ?? 0) - i.paid));
      return [{ number: i.number, title: x.title, total: i.total, left, nowDue, refunded: i.total > 0 && i.back >= i.total, due: i.due, soon: left > 0 && (!i.due || i.due <= soon), late: left > 0 && !!i.due && i.due < today, currency: org.currency, url: nowDue ? proposalUrl(x.id) : invoicePublicUrl(i.token) }];
    }),
    requests: requests.map(({ id, ...r }) => ({ ...r, url: payUrl(id) })),
    orders: orders.slice(0, RECEIPTS).map((o) => ({ url: orderUrl(o.id), number: o.number, name: o.lines[0]?.name ?? "Order", more: Math.max(0, o.lines.length - 1), totalCents: o.totalCents, currency: o.currency, paidAt: o.paidAt, refunded: o.totalCents > 0 && (o.back ?? 0) >= o.totalCents })),
    moreOrders: orders.length > RECEIPTS,
    plans: plans.filter(({ s }) => !paidOff(s)).map(({ s }) => ({ url: orderUrl(s.orderId), name: s.line.name, every: s.every as "month" | "year", totalCents: s.totalCents, currency: s.currency, paidUntil: s.paidUntil, left: s.payments === null ? null : s.payments - s.paidCount, state: s.status === "late" ? ("late" as const) : s.stopping ? ("stopping" as const) : ("active" as const) })),
    meetings: meetings.map((m) => ({ url: manageUrl(m.id), title: m.title, startsAt: m.startsAt, how: MEET_HOW[m.how as MeetHow] ?? null, timezone: m.tz ?? p.timezone ?? org.timezone })),
    courses: places.map(({ m, title }) => ({ url: learnUrl(m), title, name: m.name, state: m.completedAt ? ("done" as const) : m.lastSeenAt ? ("going" as const) : ("new" as const) })),
    files: shared,
    asked: asked.map(({ id, what }) => ({ id, what })),
    sent,
  };
}
export type ClientPage = Extract<NonNullable<Awaited<ReturnType<typeof clientPage>>>, { gone: false }>;

/** Their browser showed it for a few seconds. One line a day is enough to know they look at it. */
export async function clientPageOpened(token: string, now = new Date()) {
  const f = await behind(token);
  if (!f || f.gone) return;
  await withSystemTenant({ organizationId: f.org.id, userId: null }, async (tx) => {
    // Locked, so two browsers at once don't both write it down.
    const [p] = await tx.select({ id: P.id }).from(P).where(and(eq(P.id, f.p.id), eq(P.organizationId, f.org.id))).for("update");
    if (!p || (await lastOpened(tx, f.org.id, p.id, new Date(now.getTime() - 86400_000)))) return;
    await recordActivity(tx, { organizationId: f.org.id, userId: null }, p.id, { kind: "portal", title: OPENED });
  });
}
const OPENED = "Opened their client page";
async function lastOpened(tx: Tx, organizationId: string, prospectId: string, since?: Date) {
  const A = outboundActivity;
  const [r] = await tx.select({ at: A.createdAt }).from(A).where(and(eq(A.organizationId, organizationId), eq(A.prospectId, prospectId), eq(A.kind, "portal"), eq(A.title, OPENED), since ? gt(A.createdAt, since) : undefined)).orderBy(desc(A.createdAt)).limit(1);
  return r?.at ?? null;
}

// ---- Files on it ----

const sharedWith = (p: Pick<Prospect, "id" | "organizationId">) => and(eq(F.organizationId, p.organizationId), eq(F.entityType, PROSPECT_FILE), eq(F.entityId, p.id), isNotNull(F.sharedAt), isNull(F.deletedAt));

/** One shared file, for whoever has the link to the page. It stops as soon as the file is taken off the page. */
export async function clientFile(token: string, id: string) {
  const f = z.uuid().safeParse(id).success ? await behind(token) : null;
  if (!f || f.gone) return null;
  const [r] = await db().select().from(F).where(and(eq(F.id, id), sharedWith(f.p)));
  const body = r ? await storage().get(r.storageKey) : null;
  // Only what every browser shows safely opens in it. The rest downloads.
  return body ? { body, name: r.filename, type: r.contentType, inline: LINK_TYPES.split(",").includes(r.contentType) } : null;
}

/** How many files can come in from one client, and in one day. The team's own files have their own room. */
const FROM_THEM = 60;
const FROM_THEM_A_DAY = 40;

/**
 * A file from whoever has the link to the page. It's kept with the client, and only the team can open it. `first` is
 * the one that starts a batch of `count`, so ten files make one alert.
 */
export async function takeClientFile(token: string, v: { requestId: string | null; name: string; bytes: Uint8Array; first: boolean; count: number }) {
  const f = await behind(token);
  if (!f || f.gone) throw notFound("Page");
  const { org, p } = f;
  if (!v.bytes.byteLength) throw invalid("That file is empty.");
  if (v.bytes.byteLength > SEND_LIMIT) throw invalid("That file is over 4 MB.");
  const type = sniffType(v.bytes);
  if (!type) throw invalid("Send a PDF or a picture (JPG, PNG, WebP or HEIC).");
  if (!(await rateLimit(`client-send:${p.id}`, FROM_THEM_A_DAY, 86400))) throw precondition(`That's a lot of files for one day. Send the rest tomorrow, or get in touch with ${org.name}.`);
  const R = outboundFileRequests;
  const id = crypto.randomUUID();
  const key = `${org.id}/${new Date().toISOString().slice(0, 7)}/${id}.${FILE_EXT[type]}`;
  const name = safeFileName(v.name, type);
  await storage().put(key, v.bytes, type);
  try {
    const { what, ownerId, tell } = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
      // Locked, and read again: the page may have been turned off while the file was on its way.
      const [now] = await tx.select().from(P).where(and(eq(P.id, p.id), eq(P.organizationId, org.id))).for("update");
      if (!now || now.portalOff || now.portalKey !== p.portalKey) throw notFound("Page");
      const [{ n, lately }] = await tx.select({ n: sql<number>`count(*)::int`, lately: sql<number>`(count(*) filter (where ${F.createdAt} > now() - interval '10 minutes'))::int` }).from(F).where(and(eq(F.organizationId, org.id), eq(F.entityType, PROSPECT_FILE), eq(F.entityId, p.id), eq(F.kind, FROM_CLIENT), isNull(F.deletedAt)));
      if (n >= FROM_THEM) throw precondition(`There's no room for more files here. Get in touch with ${org.name}.`);
      const [r] = v.requestId && z.uuid().safeParse(v.requestId).success ? await tx.select().from(R).where(and(eq(R.id, v.requestId), eq(R.organizationId, org.id), eq(R.prospectId, p.id))) : [];
      await tx.insert(F).values({ id, organizationId: org.id, storageKey: key, filename: name, contentType: type, sizeBytes: v.bytes.byteLength, entityType: PROSPECT_FILE, entityId: p.id, kind: FROM_CLIENT, caption: r?.what ?? null });
      if (r && !r.doneAt) await tx.update(R).set({ doneAt: new Date() }).where(eq(R.id, r.id));
      await recordActivity(tx, { organizationId: org.id, userId: null }, p.id, { kind: "portal", title: `Sent you a file: ${name}`, detail: r ? `You asked for: ${r.what}` : null });
      // Their browser says what starts a batch. It can't keep a file quiet: after ten minutes without one, it counts anyway.
      const tell = v.first || !lately;
      if (tell) await visitorCtx(tx, org.id).emit({ type: "outbound.file_received", entityType: "outbound_prospect", entityId: p.id, payload: { fileId: id } });
      return { what: r?.what ?? null, ownerId: now.ownerId, tell };
    });
    if (tell && (await rateLimit(`client-send-alert:${p.id}`, 6, 3600)))
      await notifyAboutProspect(org.id, p.id, ownerId, "leads.edit", { type: "outbound.file", title: `${p.company} sent you ${v.count > 1 ? "files" : "a file"}`, body: what ? `You asked for: ${what}` : name, link: `/outbound/prospects/${p.id}` }).catch((e) => console.error(e));
    return { id, name, what };
  } catch (e) {
    await storage().remove(key).catch((x) => console.error("file", x));
    throw e;
  }
}

export const shareFile = defineCommand({
  name: "outbound.shareFile",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), shared: z.boolean() }),
  run: async ({ tx, actor }, { id, shared }) => {
    await assertAgency(tx, actor);
    const [f] = await tx.select({ id: F.id, name: F.filename, prospectId: F.entityId, sharedAt: F.sharedAt }).from(F).where(and(eq(F.organizationId, actor.organizationId), eq(F.entityType, PROSPECT_FILE), isNull(F.deletedAt), eq(F.id, id))).for("update");
    if (!f?.prospectId) throw notFound("File");
    const p = await getProspect(tx, actor, f.prospectId);
    if (Boolean(f.sharedAt) === shared) return { prospectId: p.id };
    await tx.update(F).set({ sharedAt: shared ? new Date() : null }).where(eq(F.id, f.id));
    await recordActivity(tx, actor, p.id, { kind: "portal", title: shared ? `Put on their client page: ${f.name}` : `Taken off their client page: ${f.name}` });
    return { prospectId: p.id };
  },
});

// ---- The team's side ----

export async function portalOf(tx: Tx, p: Prospect) {
  const [org] = await tx.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, p.organizationId));
  return { url: portalUrl(p), off: p.portalOff, unchecked: p.unchecked as ("email" | "phone")[], openedAt: await lastOpened(tx, p.organizationId, p.id), again: `${appUrl()}/client/find/${org.slug}`, asked: await openRequests(tx, p.organizationId, p.id) };
}

async function mine(tx: Tx, actor: Actor, id: string) {
  await assertAgency(tx, actor);
  await getProspect(tx, actor, id);
  const [p] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, actor.organizationId))).for("update");
  if (!p) throw notFound("Prospect");
  return p;
}

/** The old link stops at once, for everybody who has it. */
export const replacePortalLink = defineCommand({
  name: "outbound.replacePortalLink",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    const p = await mine(tx, actor, id);
    await tx.update(P).set({ portalKey: p.portalKey + 1 }).where(eq(P.id, p.id));
    await recordActivity(tx, actor, p.id, { kind: "portal", title: "Replaced the link to their client page" });
    return { url: portalUrl({ id: p.id, portalKey: p.portalKey + 1 }) };
  },
});

export const setPortalOpen = defineCommand({
  name: "outbound.setPortalOpen",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), open: z.boolean() }),
  run: async ({ tx, actor }, { id, open }) => {
    const p = await mine(tx, actor, id);
    if (p.portalOff !== open) return;
    await tx.update(P).set({ portalOff: !open }).where(eq(P.id, p.id));
    await recordActivity(tx, actor, p.id, { kind: "portal", title: open ? "Turned their client page on" : "Turned their client page off" });
  },
});

/** Somebody on the team stands behind an address a visitor typed. The value comes along, in case it changed meanwhile. */
export const confirmContact = defineCommand({
  name: "outbound.confirmContact",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), what: z.enum(["email", "phone"]), value: z.string().max(200) }),
  run: async ({ tx, actor }, { id, what, value }) => {
    const p = await mine(tx, actor, id);
    if (!p.unchecked.includes(what)) return;
    if (p[what] !== value) throw conflict("It changed since you opened this page. Reload it and look again.");
    await tx.update(P).set({ unchecked: p.unchecked.filter((x) => x !== what) }).where(eq(P.id, p.id));
    await recordActivity(tx, actor, p.id, { kind: "person", title: what === "email" ? `Checked their email address: ${value}` : "Checked their phone number" });
  },
});

// ---- Getting the link again ----

export async function portalFinder(slug: string) {
  const [org] = await db().select().from(organizations).where(eq(organizations.slug, String(slug).slice(0, 100)));
  return org && isLiveAgency(org) ? portalFace(org) : null;
}

/**
 * Emails the link again, only to an address the team sent it to before and that's still on that client's record.
 * Typing an address somewhere else never opens anything. The visitor is told the same whatever happens here.
 */
export async function sendPortalAgain(slug: string, raw: string) {
  const email = buyerEmail.safeParse(raw);
  if (!email.success) return;
  const [org] = await db().select().from(organizations).where(eq(organizations.slug, String(slug).slice(0, 100)));
  if (!org || !isLiveAgency(org) || !(await rateLimit(`client-again:${org.id}:${email.data}`, 3, 3600))) return;
  const M = outboundMessages;
  const had = await db().selectDistinct({ id: M.prospectId }).from(M).where(and(eq(M.organizationId, org.id), eq(M.channel, "email"), eq(M.status, "sent"), eq(M.sentTo, email.data), sql`${M.body} like '%/client/%'`)).limit(50);
  if (!had.length) return;
  const found: Prospect[] = [];
  for (const p of await db().select().from(P).where(and(eq(P.organizationId, org.id), inArray(P.id, had.map((h) => h.id)), eq(P.portalOff, false))).orderBy(asc(P.company))) {
    const [sent] = await db().select({ id: M.id }).from(M).where(and(eq(M.organizationId, org.id), eq(M.prospectId, p.id), eq(M.status, "sent"), eq(M.sentTo, email.data), sql`position(${`/client/${portalMark(p.id)}.`} in ${M.body}) > 0`)).limit(1);
    if (sent && (await addressesOf(db(), p)).includes(email.data)) found.push(p);
  }
  if (!found.length) return;
  const one = found.length === 1;
  const lead = one ? "You asked for the link to your page with us." : "You asked for the links to your pages with us.";
  const close = "If that wasn't you, you don't have to do anything. The link only went to this address.";
  await sendEmail({
    organizationId: org.id,
    to: email.data,
    subject: `Your page at ${org.name}`,
    category: "client_page",
    entityType: "outbound_prospect",
    entityId: found[0].id,
    html: emailLayout({
      businessName: org.name,
      heading: one ? "Your page" : "Your pages",
      bodyHtml: `<p>${lead}</p>${one ? "" : `<ul>${found.map((p) => `<li><a href="${escapeHtml(portalUrl(p))}">${escapeHtml(p.company)}</a></li>`).join("")}</ul>`}<p>${close}</p>`,
      action: one ? { label: "Open your page", url: portalUrl(found[0]) } : undefined,
    }),
    text: `${lead}\n\n${found.map((p) => (one ? portalUrl(p) : `${p.company}: ${portalUrl(p)}`)).join("\n")}\n\n${close}\n\n${org.name}`,
  });
}
