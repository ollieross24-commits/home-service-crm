import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, getTableColumns, inArray, lte, sql } from "drizzle-orm";
import { conversations, files, messages, organizations, outboundBookingTypes, outboundCampaigns, outboundLinks, outboundMessages, outboundPeople, outboundProspects, outboundReplies, user } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { sendEmail } from "@/server/integrations/email";
import { badAddress, badAddresses } from "@/server/integrations/email/problems";
import { checkMailDomains } from "@/server/integrations/email/domains";
import { newReplyAddress } from "@/server/integrations/email/replies";
import { courseVars, liveCourseKeys } from "../courses";
import { readSignedId, shortId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { batchInput, batchTimes, type Batches } from "@/lib/batches";
import { brokenLink, fillMessage, linksIn, plainWords, prospectVars, tagsUsed, textingTime, type MessageVars } from "@/lib/outbound-messages";
import { whyNot } from "@/lib/email-problems";
import { betterEmail } from "@/lib/email-typo";
import { emailPictures, type EmailCopies } from "@/lib/email-pictures";
import { emailPage, type EmailFace, type EmailLook } from "@/lib/outbound-email";
import { maySendAutomatically } from "@/lib/outbound-filters";
import { isWebAddress, savedIn, savedVars } from "@/lib/saved-details";
import { slugify } from "@/lib/utils";
import { assertTheirs, defineCommand } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { sendSms } from "../inbox";
import { agencyQuery, assertAgency, getProspect, isLiveAgency, recordActivity, visitorCtx, type Prospect } from "./gate";
import { changeTags, targetIds, targetInput } from "./contacts";
import { assertLinkFile, attachable, readAttached, sharedFileUrl, type FileRef } from "./files";
import { PAGE_OFF, portalStop, portalUrl } from "./portal-links";
import { mailKey, mailStopped, peopleTexted, personByPhone } from "./people";
import { answered, stoppedBy, theyWrote } from "./waiting";
import { savedOf } from "./saved";
import { checkEmailPictures, emailCopies } from "./pictures";
import { reportLink } from "./site-checks";
import { paymentLink, proposalLink } from "./pay-links";
import { publicBase } from "@/server/own-address";
import { threadHeaders } from "./replies";

/**
 * Texts and emails to prospects. Everything goes through one row in outbound_messages: written first, claimed once,
 * checked again at the moment it goes out, and never retried when nobody can tell whether it left.
 */

const M = outboundMessages;
export type Channel = "email" | "sms";
export type MessageSource = "manual" | "bulk" | "workflow" | "booking" | "proposal";
type Org = typeof organizations.$inferSelect;
type Ctx = { tx: Tx; actor: Pick<Actor, "organizationId" | "userId"> };

/** Gmail stops an account that sends about 500 a day. Bulk and workflow emails stay under that, with room for the rest. */
export const DAILY_EMAILS = 400;

// ---- Who may get what ----

type Reach = Pick<Prospect, "email" | "phone" | "consentBasis" | "consentAt" | "dndEmail" | "dndSms" | "dnc">;
export function mayMessage(channel: Channel, source: MessageSource, p: Reach, now = new Date()): { ok: true } | { ok: false; reason: string } {
  if (channel === "email" ? !p.email : !p.phone) return { ok: false, reason: channel === "email" ? "No email address" : "No phone number" };
  if (channel === "email" ? p.dndEmail : p.dndSms) return { ok: false, reason: channel === "email" ? "Asked not to be emailed" : "Asked not to be texted" };
  // About a meeting they booked themselves: a reminder, not a pitch.
  if (source === "booking") return { ok: true };
  if (source === "bulk" || source === "workflow") return p.dnc ? { ok: false, reason: "Marked do not call" } : maySendAutomatically(channel, p, now);
  return p.consentBasis ? { ok: true } : { ok: false, reason: "No consent recorded" };
}

const mailingAddress = (o: Org) => [o.addressLine1, o.city, o.province, o.postalCode].filter(Boolean).join(", ");
export async function orgOf(tx: Tx, organizationId: string): Promise<Org> {
  const [o] = await tx.select().from(organizations).where(eq(organizations.id, organizationId));
  if (!o) throw notFound("Business");
  return o;
}
export function assertAddress(o: Org) {
  if (!o.addressLine1?.trim()) throw precondition("Emails to prospects must show your mailing address, by law. Add it under Settings, Company first.");
}

export const words = { channel: z.enum(["email", "sms"]), subject: z.string().trim().max(200).optional(), body: z.string().trim().min(1, "Write a message").max(10_000) };
type Words = { channel: Channel; subject?: string; body: string };
export async function checkWords(tx: Tx, organizationId: string, v: Words) {
  if (v.channel === "email" && !v.subject) throw invalid("Add a subject", { subject: ["Add a subject"] });
  const broken = v.channel === "email" ? brokenLink(v.body) : null;
  if (broken) throw invalid(`The ${broken} needs a full web address, starting with https://`, { body: [`The ${broken} needs a full web address, starting with https://`] });
  if (v.channel === "sms" && emailPictures(v.body).length) throw invalid("A picture can only go in an email. Take it out to send this as a text.", { body: ["Take out the picture to send this as a text"] });
  if (v.channel === "email") await checkEmailPictures(tx, organizationId, v.body);
  if (v.channel === "sms" && v.body.length > 1000) throw invalid("Keep a text under 1,000 characters", { body: ["Keep a text under 1,000 characters"] });
  const mine = savedIn(`${v.subject ?? ""} ${v.body}`);
  if (mine.length) {
    const saved = await savedOf(tx, organizationId);
    const gone = mine.find((k) => !Object.hasOwn(saved, k));
    if (gone) throw invalid(`There's no saved detail called ${gone}.`, { body: ["Take out the saved detail that no longer exists."] });
    const nowhere = v.channel === "email" ? mine.find((k) => !isWebAddress(saved[k]) && new RegExp(`\\]\\(\\{\\{\\s*saved\\.${k}\\s*\\}\\}\\)`, "i").test(v.body)) : null;
    if (nowhere) throw invalid("A button can only lead to a saved detail that's a full web address, starting with https://", { body: ["That saved detail isn't a web address"] });
  }
  const keys = tagsUsed(`${v.subject ?? ""} ${v.body}`).filter((t) => /^(link|book|course)\./.test(t));
  if (!keys.length) return;
  const have = new Set((await tx.select({ key: outboundLinks.key }).from(outboundLinks).where(eq(outboundLinks.organizationId, organizationId))).map((l) => `link.${l.key}`));
  for (const b of await tx.select({ key: outboundBookingTypes.key }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, organizationId), eq(outboundBookingTypes.active, true)))) have.add(`book.${b.key}`);
  for (const c of await liveCourseKeys(tx, organizationId)) have.add(`course.${c.key}`);
  const bad = keys.find((k) => !have.has(k));
  if (bad) throw invalid(`There's no ${bad.startsWith("link.") ? "trigger link" : bad.startsWith("book.") ? "open booking page" : "live course"} called ${bad.slice(bad.indexOf(".") + 1)}.`, { body: ["Take out the link that no longer exists."] });
}

// ---- Queue ----

/** Writes one message down to be sent at `sendAt`. Returns the reason instead when this person can't get it. */
export async function queueMessage(ctx: Ctx, p: Prospect, v: Words & { source: MessageSource; sendAt?: Date; campaignId?: string; bookingId?: string; runId?: string; files?: FileRef[] }): Promise<{ id: string } | { skipped: string }> {
  const gate = mayMessage(v.channel, v.source, p);
  if (!gate.ok) return { skipped: gate.reason };
  const bad = v.channel === "email" ? await badAddress(ctx.tx, ctx.actor.organizationId, p.email) : null;
  if (bad) return { skipped: whyNot(bad.kind) };
  const [row] = await ctx.tx
    .insert(M)
    .values({ organizationId: ctx.actor.organizationId, prospectId: p.id, channel: v.channel, source: v.source, subject: v.channel === "email" ? v.subject : null, body: v.body, files: v.files ?? [], sendAt: v.sendAt ?? new Date(), campaignId: v.campaignId, bookingId: v.bookingId, runId: v.runId, userId: ctx.actor.userId })
    .returning({ id: M.id });
  return row;
}

const when = z.union([z.iso.datetime({ offset: true }), z.literal(""), z.null()]).optional().transform((v) => (v ? new Date(v) : null));
function assertWhen(d: Date | null) {
  if (d && d.getTime() < Date.now() - 60_000) throw invalid("Pick a time that hasn't passed", { sendAt: ["Pick a time that hasn't passed"] });
  if (d && d.getTime() > Date.now() + 366 * 86400_000) throw invalid("Pick a time within a year", { sendAt: ["Pick a time within a year"] });
}

/** Checks a message somebody wrote to one prospect and writes it down to go out. */
export async function writeTo(ctx: Ctx, prospectId: string, v: Words & { source: "manual" | "proposal"; sendAt?: Date; fileIds?: string[] }) {
  const { tx, actor } = ctx;
  const p = await getProspect(tx, actor, prospectId);
  const org = await orgOf(tx, actor.organizationId);
  if (v.channel === "email") assertAddress(org);
  await checkWords(tx, actor.organizationId, v);
  const shut = portalStop(p, v.channel, `${v.subject ?? ""}\n${v.body}`);
  if (shut) throw precondition(`${shut}. ${shut === PAGE_OFF ? "Turn it on" : "Look"} under Client page on their record first.`);
  const { missing } = fillMessage(`${v.subject ?? ""}\n${v.body}`, await varsFor(tx, org, p, actor.userId, "preview", `${v.subject ?? ""} ${v.body}`));
  if (missing.length) throw invalid(`There's nothing saved for ${missing.map((m) => `{{${m}}}`).join(", ")}. Fill it in on their record or take it out.`);
  if (v.fileIds?.length && v.channel !== "email") throw invalid("Files can only go with an email. For a text, use a trigger link that opens the file.");
  const r = await queueMessage(ctx, p, { ...v, files: await attachable(tx, actor.organizationId, p.id, v.fileIds ?? []) });
  if ("skipped" in r) throw precondition(r.skipped === "No consent recorded" ? "Record why you can message them first, under Email and text consent." : `${r.skipped}, so this can't go out.`);
  return r;
}

const writeMessage = defineCommand({
  name: "outbound.message",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), ...words, sendAt: when, fileIds: z.array(z.uuid()).max(20).default([]) }),
  run: async (ctx, { prospectId, ...v }) => {
    await assertAgency(ctx.tx, ctx.actor);
    assertWhen(v.sendAt);
    return writeTo(ctx, prospectId, { ...v, source: "manual", sendAt: v.sendAt ?? undefined });
  },
});

/** One message from a person to a prospect, now or at a set time. */
export async function messageProspect(actor: Actor, raw: Parameters<typeof writeMessage.orThrow>[1]) {
  const { id } = await writeMessage.orThrow(actor, raw);
  if (raw.sendAt) return { id, status: "scheduled", error: null as string | null };
  return { id, ...(await deliverMessage(id)) };
}

export const cancelMessage = defineCommand({
  name: "outbound.cancelMessage",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const [r] = await tx.update(M).set({ status: "canceled" }).where(and(eq(M.id, id), eq(M.organizationId, actor.organizationId), eq(M.status, "scheduled"))).returning({ id: M.id });
    if (!r) throw precondition("It has already gone out or been canceled.");
    return r;
  },
});

/** Stops everything still waiting for a prospect, for one channel or both. */
export const stopWaiting = (tx: Tx, organizationId: string, prospectId: string, channel?: Channel) =>
  tx.update(M).set({ status: "canceled", error: "They asked to stop" }).where(and(eq(M.organizationId, organizationId), eq(M.prospectId, prospectId), eq(M.status, "scheduled"), channel ? eq(M.channel, channel) : undefined));

// ---- Send ----

export async function varsFor(tx: Tx, org: Org, p: Prospect, userId: string | null, messageId: string, words: string): Promise<MessageVars> {
  const [me] = userId ? await tx.select({ name: user.name }).from(user).where(eq(user.id, userId)) : [];
  const links = await tx.select({ key: outboundLinks.key, code: outboundLinks.code }).from(outboundLinks).where(eq(outboundLinks.organizationId, org.id));
  const books = await tx.select({ key: outboundBookingTypes.key, slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, org.id), eq(outboundBookingTypes.active, true)));
  // Booking pages are on the business's own address when it has one. Links that count and stop links stay on Squall's, so they outlive it.
  const base = books.length && tagsUsed(words).some((t) => t.startsWith("book.")) ? await publicBase(org.id) : appUrl();
  const m = messageId === "preview" ? "" : `?m=${shortId(messageId)}`;
  // Only the courses this message names, because filling one in gives the person a place in it.
  const taught = await courseVars(tx, org, p, tagsUsed(words).flatMap((t) => (t.startsWith("course.") ? [t.slice(7)] : [])), messageId === "preview");
  const report = tagsUsed(words).includes("website_report") ? await reportLink(tx, p) : null;
  const pay = tagsUsed(words).includes("payment_link") ? await paymentLink(tx, p) : null;
  const offer = tagsUsed(words).includes("proposal_link") ? await proposalLink(tx, p) : null;
  const page = tagsUsed(words).includes("portal_link") && !p.portalOff ? portalUrl(p) : null;
  const saved = tagsUsed(words).some((t) => t.startsWith("saved.")) ? savedVars(await savedOf(tx, org.id)) : {};
  return { ...taught, ...saved, website_report: report, payment_link: pay, proposal_link: offer, portal_link: page, ...prospectVars(p, { name: me?.name ?? null, company: org.name, phone: org.phone }), ...Object.fromEntries(links.map((l) => [`link.${l.key}`, `${appUrl()}/go/${l.code}${m}`])), ...Object.fromEntries(books.map((b) => [`book.${b.key}`, `${base}/b/${b.slug}?p=${signId("book", p.id)}`])) };
}

/** Goes by address, not by record: a prospect can be merged, or get another main contact, after the email went out. */
export const stopUrl = (organizationId: string, email: string) => `${appUrl()}/stop/${signId("stop", mailKey(organizationId, email))}`;

const signature = (org: Org) => [org.legalName ?? org.name, mailingAddress(org), org.phone].filter((x) => x);
export const emailFace = (o: Org): EmailFace => ({ name: o.name, logoUrl: /^https?:\/\//.test(o.logoUrl ?? "") ? o.logoUrl : null, color: o.branding.primaryColor ?? "#0f766e" });
/** Emails a person writes to one prospect always look personal. The rest follow what the business picked. */
export const lookOf = (org: Org, auto: boolean): EmailLook => (auto ? (org.branding.emailLook ?? "plain") : "plain");

/** An email as it leaves. Used for the real thing, the preview and a test to yourself, so all three match. `stop` is null where nobody can stop anything. */
export function emailHtml(org: Org, v: { look: EmailLook; body: string; pictures?: EmailCopies; href: (url: string) => string; ask: boolean; stop: string | null; end?: string }) {
  const stop = !v.ask ? "" : v.stop ? `<br><a href="${escapeHtml(v.stop)}" style="color:inherit">Stop these emails</a>` : "<br><u>Stop these emails</u>";
  return emailPage({ look: v.look, face: emailFace(org), body: v.body, pictures: v.pictures, href: v.href, foot: `${signature(org).map((x) => escapeHtml(x!)).join(", ")}${stop}`, end: v.end });
}

type Sent = { status: string; error: string | null };

/** Sends one waiting message, at most once, whoever calls. */
export async function deliverMessage(id: string, now = new Date()): Promise<Sent> {
  const db = systemDb();
  const [m] = await db.update(M).set({ status: "sending" }).where(and(eq(M.id, id), eq(M.status, "scheduled"))).returning();
  if (!m) return { status: "canceled", error: "It has already gone out or been canceled." };
  const end = async (status: string, error: string | null, extra: Partial<typeof M.$inferInsert> = {}): Promise<Sent> => {
    await db.update(M).set({ status, error, ...extra }).where(eq(M.id, id));
    return { status, error };
  };
  const automatic = m.source === "bulk" || m.source === "workflow";
  try {
    const found = await db.select({ p: outboundProspects, org: organizations }).from(outboundProspects).innerJoin(organizations, eq(organizations.id, outboundProspects.organizationId)).where(eq(outboundProspects.id, m.prospectId));
    const { p, org } = found[0] ?? {};
    if (!p || !org || !isLiveAgency(org)) return end("skipped", "The prospect or business is gone");
    // They may have said stop since this was written.
    const gate = mayMessage(m.channel as Channel, m.source as MessageSource, p, now);
    if (!gate.ok) return end("skipped", gate.reason);
    if (m.channel === "email" && (await mailStopped(db as unknown as Tx, org.id, p.email!))) return end("skipped", "Somebody with this address asked not to be emailed");
    if (m.channel === "email") await checkMailDomains([p.email]).catch((e) => console.error(e));
    const bad = m.channel === "email" ? await badAddress(db, org.id, p.email) : null;
    if (bad) return end("skipped", whyNot(bad.kind));
    if (m.channel === "sms" && m.source !== "manual" && m.source !== "proposal") {
      const at = textingTime(p.timezone ?? org.timezone, now);
      if (at > now) return end("scheduled", null, { sendAt: at });
    }
    if (m.channel === "email" && automatic) {
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(M).where(and(eq(M.organizationId, org.id), eq(M.channel, "email"), sql`${M.sentAt} > ${new Date(now.getTime() - 86400_000).toISOString()}`));
      if (n >= DAILY_EMAILS) return end("scheduled", null, { sendAt: new Date(now.getTime() + 3600_000) });
    }
    const vars = await varsFor(db as unknown as Tx, org, p, m.userId, m.id, `${m.subject ?? ""} ${m.body}`);
    const body = fillMessage(m.body, vars);
    const subject = fillMessage(m.subject ?? "", vars);
    // A detail can have several lines. A subject is always one.
    subject.text = subject.text.replace(/\s+/g, " ").trim();
    // Asked again as it leaves: the page may be turned off by now, or a visitor filled in the address meanwhile.
    const shut = portalStop(p, m.channel as Channel, `${m.subject ?? ""}\n${m.body}\n${subject.text}\n${body.text}`);
    if (shut) return end("skipped", shut);
    const missing = [...body.missing, ...subject.missing];
    if (missing.length) return end("skipped", `Nothing saved for ${missing.map((x) => `{{${x}}}`).join(", ")}`);
    const broken = m.channel === "email" ? brokenLink(body.text) : null;
    if (broken) return end("skipped", `The ${broken} has no web address for them`);
    // Taken from the words as written, so nothing a prospect typed about themselves can put a picture in.
    const pictures = m.channel === "email" ? await emailCopies(db as unknown as Tx, org.id, m.body) : new Map();
    if (m.channel === "email" && emailPictures(m.body).some((p) => !pictures.has(p.id))) return end("failed", "A picture in it was deleted, so it didn't go out");

    let error: string | null = null;
    // What's kept and shown afterwards. Buttons are written out, because a text or a list can't show one.
    let text = plainWords(body.text);
    if (m.channel === "sms") {
      if (automatic) text = `${text}\n${text.toLowerCase().includes(org.name.toLowerCase()) ? "" : `${org.name}. `}Reply STOP to opt out.`;
      const r = await sendSms({ ...systemActor(org), userId: m.userId }, { phone: p.phone!, body: text, category: "outbound" });
      if (!r.ok) error = r.error.message;
      else if (r.data.status === "failed" || r.data.status === "not_sent") error = r.data.error ?? "It didn't go out";
    } else {
      const links = linksIn(body.text);
      const own = `${appUrl()}/go/`;
      const back = await newReplyAddress();
      await db.update(M).set({ links, sentTo: p.email!.toLowerCase(), replyCode: back?.code ?? null }).where(eq(M.id, m.id));
      const attachments = await readAttached(org.id, p.id, m.files);
      if (!attachments) return end("failed", "A file on it was deleted, so it didn't go out");
      const pitch = m.source !== "booking";
      const href = (u: string) => (u.startsWith(own) || !links.includes(u) ? u : `${own}m/${shortId(m.id)}/${links.indexOf(u)}`);
      const r = await sendEmail({
        organizationId: org.id,
        to: p.email!,
        subject: subject.text,
        category: "outbound",
        entityType: "outbound_message",
        entityId: m.id,
        alsoReplyTo: back?.address,
        attachments: attachments.length ? attachments : undefined,
        html: emailHtml(org, { look: lookOf(org, automatic || m.source === "booking"), body: body.text, pictures, href, ask: pitch, stop: stopUrl(org.id, p.email!), end: `<img src="${own}o/${shortId(m.id)}" width="1" height="1" alt="">` }),
        text: `${text}\n\n${signature(org).join(", ")}${pitch ? `\nStop these emails: ${stopUrl(org.id, p.email!)}` : ""}`,
        headers: {
          ...(await threadHeaders(db as unknown as Tx, org.id, p.id, p.email!, subject.text)),
          ...(pitch ? { "List-Unsubscribe": `<${stopUrl(org.id, p.email!)}/now>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}),
        },
      });
      if (r.status !== "sent") error = r.error ?? "It didn't go out";
    }
    if (error) return end("failed", error.slice(0, 500));
    await end("sent", null, { sentAt: new Date(), subject: m.channel === "email" ? subject.text : null, body: text, pictures: [...pictures.keys()] });
    await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
      // Only what a person wrote to them is an answer.
      if (m.source === "manual" || m.source === "proposal") await answered(tx, org.id, { prospectId: p.id, phone: m.channel === "sms" ? p.phone : null }, m.createdAt);
      await recordActivity(tx, { organizationId: org.id, userId: m.userId }, p.id, { kind: m.channel as "sms", title: m.channel === "email" ? `Email: ${subject.text}` : "Text sent", detail: text });
    }).catch((e) => console.error(e));
    return { status: "sent", error: null };
  } catch (e) {
    console.error(e);
    return end("failed", "Something went wrong while sending. Check with them before sending it again.");
  }
}

/** Sends what's due. Called from the heartbeat, so it stays short: whatever is left goes in the next round. */
export async function processDueMessages(now = new Date(), limit = 40) {
  const db = systemDb();
  await db.update(M).set({ status: "failed", error: "Squall was cut off while sending this, so it may or may not have gone out." }).where(and(eq(M.status, "sending"), lte(M.updatedAt, new Date(now.getTime() - 15 * 60_000))));
  const due = await db.select({ id: M.id }).from(M).where(and(eq(M.status, "scheduled"), lte(M.sendAt, now))).orderBy(asc(M.sendAt)).limit(limit);
  const stopAt = Date.now() + 40_000;
  let sent = 0;
  for (const d of due) {
    if (Date.now() > stopAt) break;
    if ((await deliverMessage(d.id, now)).status === "sent") sent++;
  }
  return { due: due.length, sent };
}

// ---- Many at once ----

async function sortAudience(tx: Tx, actor: Parameters<typeof targetIds>[1], target: z.output<typeof targetInput>, channel: Channel) {
  const { organizationId } = actor;
  const ids = await targetIds(tx, actor, target);
  const rows = ids.length ? await tx.select().from(outboundProspects).where(and(eq(outboundProspects.organizationId, organizationId), inArray(outboundProspects.id, ids))).orderBy(asc(outboundProspects.createdAt), asc(outboundProspects.id)) : [];
  const bad = channel === "email" ? await badAddresses(tx, organizationId, rows.flatMap((p) => p.email ?? [])) : new Map<string, never>();
  const seen = new Set<string>();
  const ok: Prospect[] = [];
  const skipped: { p: Prospect; reason: string }[] = [];
  for (const p of rows) {
    const gate = mayMessage(channel, "bulk", p);
    const to = (channel === "email" ? p.email : p.phone)?.toLowerCase() ?? "";
    if (!gate.ok) skipped.push({ p, reason: gate.reason });
    else if (bad.has(to)) skipped.push({ p, reason: whyNot(bad.get(to)!.kind) });
    else if (seen.has(to)) skipped.push({ p, reason: channel === "email" ? "Same email as someone else here" : "Same number as someone else here" });
    else {
      seen.add(to);
      ok.push(p);
    }
  }
  return { ok, skipped };
}

/** How many of these prospects can get an email or a text, and why the others can't. */
export async function previewBulk(actor: Actor, raw: z.input<typeof targetInput>, on: Channel) {
  const [target, channel] = [targetInput.parse(raw), z.enum(["email", "sms"]).parse(on)];
  // What doesn't fit in the time is looked up when it's their turn.
  if (channel === "email") await checkMailDomains((await agencyQuery(actor, "leads.edit", (tx) => sortAudience(tx, actor, target, channel))).ok.map((p) => p.email), { ms: 6000 }).catch((e) => console.error(e));
  return agencyQuery(actor, "leads.edit", async (tx) => {
    const { ok, skipped } = await sortAudience(tx, actor, target, channel);
    const why = new Map<string, number>();
    for (const s of skipped) why.set(s.reason, (why.get(s.reason) ?? 0) + 1);
    // Also those left out because the misspelled address goes nowhere: fixing it brings them back.
    const odd = channel === "email" ? [...ok, ...skipped.filter((s) => s.reason === whyNot("nowhere")).map((s) => s.p)].flatMap((p) => { const meant = betterEmail(p.email); return meant ? [{ id: p.id, company: p.company, email: p.email!, meant }] : []; }) : [];
    return { ok: ok.length, skipped: [...why].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n), odd: odd.slice(0, 100) };
  });
}

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** When each of these people is up: all at once, or some at a time. The first time is also the start of the whole thing. */
export function timesFor(from: Date, people: number, batches: Batches | null | undefined, tz: string): { first: Date; at: (i: number) => Date } {
  if (!batches) return { first: from, at: () => from };
  const times = batchTimes(from, people, batches, tz);
  if (times.at(-1)!.getTime() > Date.now() + 366 * 86400_000) throw invalid("This would take more than a year. Send more at a time, or more often.", { batches: ["This would take more than a year"] });
  return { first: times[0], at: (i) => times[Math.floor(i / batches.size)] };
}

export const sendBulk = defineCommand({
  name: "outbound.sendBulk",
  permission: "leads.edit",
  input: z.object({ target: targetInput, name: z.string().trim().min(1, "Name it").max(100), ...words, /** Half the people get this one instead. */ subjectB: z.string().trim().max(200).default(""), sendAt: when, batches: batchInput.nullish() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    assertWhen(v.sendAt);
    if (v.channel === "email") assertAddress(await orgOf(tx, actor.organizationId));
    await checkWords(tx, actor.organizationId, v);
    const second = v.channel === "email" && v.subjectB ? v.subjectB : null;
    if (second) {
      if (second === v.subject) throw invalid("The two subjects are the same", { subjectB: ["Write a different one"] });
      await checkWords(tx, actor.organizationId, { ...v, subject: second });
    }
    const { ok, skipped } = await sortAudience(tx, actor, v.target, v.channel);
    if (!ok.length) throw precondition("Nobody here can get this. Record consent for them first.");
    if (second && ok.length < 2) throw precondition("Two subjects need at least two people.");
    const { first: sendAt, at } = timesFor(v.sendAt ?? new Date(), ok.length, v.batches, actor.timezone);
    const [c] = await tx.insert(outboundCampaigns).values({ organizationId: actor.organizationId, name: v.name, channel: v.channel, subject: v.channel === "email" ? v.subject : null, subjectB: second, body: v.body, rules: v.target.audience?.rules ?? null, sendAt, batches: v.batches ?? null, createdBy: actor.userId }).returning({ id: outboundCampaigns.id });
    const base = { organizationId: actor.organizationId, campaignId: c.id, channel: v.channel, source: "bulk", subject: v.channel === "email" ? v.subject : null, body: v.body, sendAt, userId: actor.userId };
    // Who gets which is drawn by lot, then they take turns, so both halves are the same size and go out side by side.
    const mixed = second ? shuffled(ok) : ok;
    const rows = [...mixed.map((p, i) => ({ ...base, ...(second && i % 2 ? { subject: second, variant: "b" } : { variant: second ? "a" : null }), prospectId: p.id, sendAt: at(i), status: "scheduled", error: null as string | null })), ...skipped.map((s) => ({ ...base, prospectId: s.p.id, status: "skipped", error: s.reason }))];
    for (let i = 0; i < rows.length; i += 500) await tx.insert(M).values(rows.slice(i, i + 500));
    return { id: c.id, count: ok.length, skipped: skipped.length, first: sendAt, now: v.batches ? Math.min(v.batches.size, ok.length) : ok.length };
  },
});

export const cancelBulk = defineCommand({
  name: "outbound.cancelBulk",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const [c] = await tx.update(outboundCampaigns).set({ canceledAt: new Date() }).where(and(eq(outboundCampaigns.id, id), eq(outboundCampaigns.organizationId, actor.organizationId))).returning({ id: outboundCampaigns.id });
    if (!c) throw notFound("Message");
    if (actor.ownProspectsOnly) {
      const open = await tx.select({ id: M.prospectId }).from(M).where(and(eq(M.campaignId, id), eq(M.organizationId, actor.organizationId), eq(M.status, "scheduled")));
      await assertTheirs(tx, actor, open, "This also goes to other people's prospects. Ask whoever sent it to stop it.");
    }
    const gone = await tx.update(M).set({ status: "canceled" }).where(and(eq(M.campaignId, id), eq(M.organizationId, actor.organizationId), eq(M.status, "scheduled"))).returning({ id: M.id });
    return { stopped: gone.length };
  },
});

export const listBulk = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const n = (cond: string) => sql<number>`(select count(*)::int from outbound_messages m where m.campaign_id = "outbound_campaigns"."id" and ${sql.raw(cond)})`;
    /** When the next or the last batch still ahead goes. The one going out now doesn't count. */
    const edge = (f: "min" | "max") => sql<string | null>`(select ${sql.raw(f)}(m.send_at) from outbound_messages m where m.campaign_id = "outbound_campaigns"."id" and m.status = 'scheduled' and m.send_at > now())`;
    return tx
      .select({ id: outboundCampaigns.id, name: outboundCampaigns.name, channel: outboundCampaigns.channel, subject: outboundCampaigns.subject, subjectB: outboundCampaigns.subjectB, body: outboundCampaigns.body, sendAt: outboundCampaigns.sendAt, batches: outboundCampaigns.batches, nextAt: edge("min"), lastAt: edge("max"), canceledAt: outboundCampaigns.canceledAt, waiting: n("m.status in ('scheduled','sending')"), sent: n("m.status = 'sent'"), problems: n("m.problem is not null"), opened: n("m.opened_at is not null"), clicked: n("m.clicked_at is not null"), answered: n("exists (select 1 from outbound_replies y where y.message_id = m.id and not y.automatic and not y.mine)"), failed: n("m.status = 'failed'"), skipped: n("m.status = 'skipped'"), sentB: n("m.status = 'sent' and m.variant = 'b'"), openedB: n("m.opened_at is not null and m.variant = 'b'"), clickedB: n("m.clicked_at is not null and m.variant = 'b'"), answeredB: n("m.variant = 'b' and exists (select 1 from outbound_replies y where y.message_id = m.id and not y.automatic and not y.mine)") })
      .from(outboundCampaigns)
      .where(eq(outboundCampaigns.organizationId, actor.organizationId))
      .orderBy(desc(outboundCampaigns.createdAt))
      .limit(100);
  });

export const bulkPeople = (actor: Actor, campaignId: string) =>
  agencyQuery(actor, "leads.view", (tx) =>
    tx
      .select({ id: M.id, prospectId: M.prospectId, company: outboundProspects.company, variant: M.variant, status: M.status, error: M.error, problem: M.problem, problemNote: M.problemNote, sendAt: M.sendAt, sentAt: M.sentAt, openedAt: M.openedAt, clickedAt: M.clickedAt, answered: sql<boolean>`exists (select 1 from outbound_replies y where y.message_id = ${M.id} and not y.automatic and not y.mine)` })
      .from(M)
      .innerJoin(outboundProspects, eq(outboundProspects.id, M.prospectId))
      .where(and(eq(M.organizationId, actor.organizationId), eq(M.campaignId, campaignId)))
      .orderBy(sql`${M.problem} is null`, sql`${M.clickedAt} desc nulls last`, sql`${M.openedAt} desc nulls last`, asc(M.sendAt), asc(outboundProspects.company))
      .limit(500),
  );

// ---- The conversation ----

export type ThreadItem = { id: string; channel: Channel; out: boolean; subject: string | null; body: string; status: string; error: string | null; at: Date; who: string | null; opened: boolean; clicked: boolean; files: string[]; /** Why it never arrived, or that they marked it as spam. */ problem?: { kind: string; note: string } | null; /** An out of office note. */ automatic?: boolean; /** The address it came from, when that's certain enough to answer. */ from?: string | null };

/** Texts and emails both ways, oldest first, then what's waiting to go. */
export async function prospectThread(tx: Tx, organizationId: string, prospectId: string): Promise<{ conversationId: string | null; items: ThreadItem[]; waiting: ThreadItem[] }> {
  // The main contact's own conversation. Texts with other people there are in the inbox.
  const [conv] = await tx
    .select({ id: conversations.id })
    .from(conversations)
    .innerJoin(outboundProspects, eq(outboundProspects.id, conversations.prospectId))
    .where(and(eq(conversations.organizationId, organizationId), eq(conversations.prospectId, prospectId), eq(conversations.channel, "sms"), sql`(${outboundProspects.phone} is null or right(${conversations.contactPhone}, 10) = ${outboundProspects.phone} or not exists (select 1 from outbound_people e where e.prospect_id = ${prospectId} and e.phone = right(${conversations.contactPhone}, 10)))`))
    .orderBy(sql`(right(${conversations.contactPhone}, 10) = ${outboundProspects.phone}) desc nulls last`, desc(conversations.lastMessageAt))
    .limit(1);
  const sms = conv ? await tx.select({ m: messages, who: user.name }).from(messages).leftJoin(user, eq(user.id, messages.sentBy)).where(eq(messages.conversationId, conv.id)).orderBy(desc(messages.createdAt)).limit(50) : [];
  const rows = await tx.select({ m: M, who: user.name }).from(M).leftJoin(user, eq(user.id, M.userId)).where(and(eq(M.organizationId, organizationId), eq(M.prospectId, prospectId), sql`(${M.status} in ('scheduled','sending') or (${M.channel} = 'email' and ${M.status} in ('sent','failed')))`)).orderBy(desc(M.createdAt)).limit(50);
  const mine = rows.map(({ m, who }): ThreadItem => ({ id: m.id, channel: m.channel as Channel, out: true, subject: m.subject, body: plainWords(m.body), status: m.status, error: m.error, at: m.sentAt ?? m.sendAt, who, opened: !!m.openedAt, clicked: !!m.clickedAt, files: m.files.map((f) => f.name), problem: m.problem ? { kind: m.problem, note: m.problemNote ?? "" } : null }));
  const texts = sms.map(({ m, who }): ThreadItem => ({ id: m.id, channel: "sms", out: m.direction === "outbound", subject: null, body: m.body || (m.media.length ? "Sent a photo" : ""), status: m.status, error: m.error, at: m.createdAt, who, opened: false, clicked: false, files: [] }));
  const back = await tx.select({ r: outboundReplies, by: user.name }).from(outboundReplies).leftJoin(user, eq(user.id, outboundReplies.userId)).where(and(eq(outboundReplies.organizationId, organizationId), eq(outboundReplies.prospectId, prospectId))).orderBy(desc(outboundReplies.createdAt)).limit(50);
  const replies = back.map(({ r, by }): ThreadItem => ({ id: r.id, channel: "email", out: r.mine, subject: r.subject, body: r.body || "There are no words in it. The email itself is in your own mailbox.", status: "received", error: null, at: r.createdAt, from: r.doubtful ? "" : r.fromEmail, who: r.mine ? `${r.fromName}, from their own mailbox` : r.fromEmail ? [r.fromName, r.fromEmail, r.doubtful ? "sender not confirmed" : null].filter(Boolean).join(", ") : by && `typed in by ${by}`, opened: false, clicked: false, files: r.files, automatic: r.automatic }));
  const time = (a: ThreadItem, b: ThreadItem) => a.at.getTime() - b.at.getTime();
  return { conversationId: conv?.id ?? null, items: [...texts, ...replies, ...mine.filter((m) => !["scheduled", "sending"].includes(m.status))].sort(time).slice(-50), waiting: mine.filter((m) => ["scheduled", "sending"].includes(m.status)).sort(time) };
}

/** For a reply Squall didn't get: replies aren't switched on, or they wrote to another address. */
export const logReply = defineCommand({
  name: "outbound.logReply",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), body: z.string().trim().max(5000).default(""), /** They already had their answer, from somewhere Squall can't see. */ answered: z.boolean().default(false) }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    const p = await getProspect(ctx.tx, ctx.actor, v.prospectId);
    await ctx.tx.insert(outboundReplies).values({ organizationId: ctx.actor.organizationId, prospectId: p.id, body: v.body, userId: ctx.actor.userId });
    await (v.answered ? answered(ctx.tx, ctx.actor.organizationId, { prospectId: p.id }) : theyWrote(ctx.tx, ctx.actor.organizationId, p.id));
    await recordActivity(ctx.tx, ctx.actor, p.id, { kind: "email", title: "They replied by email", detail: v.body || null });
    await ctx.emit({ type: "outbound.replied", entityType: "outbound_prospect", entityId: p.id, payload: { channel: "email" } });
  },
});

// ---- Texts coming in (called from the inbox, inside its transaction) ----

/** Links a conversation to the prospect with that number, or the one somebody with that number works at. A stop on either counts. */
export async function prospectByPhone(tx: Tx, organizationId: string, digits: string) {
  const [p] = await tx.select({ id: outboundProspects.id, company: outboundProspects.company, contactName: outboundProspects.contactName, dndSms: outboundProspects.dndSms }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, organizationId), eq(outboundProspects.phone, digits))).orderBy(desc(outboundProspects.dndSms), desc(outboundProspects.updatedAt)).limit(1);
  const e = p?.dndSms ? null : await personByPhone(tx, organizationId, digits);
  return p ? { ...p, dndSms: p.dndSms || !!e?.dndSms } : e;
}

/** STOP and START change whoever has the number; anything else is a reply. Everybody with the number is covered. */
export async function prospectTexted(tx: Tx, organizationId: string, digits: string, body: string, word: "stop" | "start" | null) {
  const all = await tx.select({ id: outboundProspects.id, consentBasis: outboundProspects.consentBasis, dndSms: outboundProspects.dndSms }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, organizationId), eq(outboundProspects.phone, digits)));
  const actor = { organizationId, userId: null };
  for (const p of all) {
    // "Yes" is also how people answer a question, so it only means START to someone who had stopped texts.
    const consent = word === "stop" ? "opted_out" : word === "start" && p.dndSms ? "opted_in" : null;
    if (consent) await tx.update(outboundProspects).set({ dndSms: consent === "opted_out" }).where(eq(outboundProspects.id, p.id));
    else await theyWrote(tx, organizationId, p.id);
    if (consent === "opted_out") {
      await stopWaiting(tx, organizationId, p.id, "sms");
      await stoppedBy(tx, organizationId, p.id, "sms");
    }
    // Writing first counts as asking (CASL gives six months), so a person can answer them.
    else if (!p.consentBasis) await tx.update(outboundProspects).set({ consentBasis: "inquiry", consentNote: "They texted us", consentAt: new Date() }).where(eq(outboundProspects.id, p.id));
    await recordActivity(tx, actor, p.id, { kind: "sms", title: consent === "opted_out" ? "Asked not to be texted" : consent === "opted_in" ? "Texts are allowed again" : "They texted", detail: body });
    if (consent !== "opted_out") await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${organizationId}, 'outbound.replied', 'outbound_prospect', ${p.id}, '{"channel":"sms"}'::jsonb)`);
  }
  for (const e of await peopleTexted(tx, organizationId, digits, word)) {
    if (all.some((p) => p.id === e.prospectId)) continue;
    if (!e.consent) await theyWrote(tx, organizationId, e.prospectId);
    await recordActivity(tx, actor, e.prospectId, { kind: "sms", title: e.consent === "opted_out" ? `${e.name} asked not to be texted` : e.consent === "opted_in" ? `${e.name} can be texted again` : `${e.name} texted`, detail: body });
    if (e.consent !== "opted_out") await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${organizationId}, 'outbound.replied', 'outbound_prospect', ${e.prospectId}, '{"channel":"sms"}'::jsonb)`);
  }
}

// ---- Stop link ----

const stopKey = (token: string) => readSignedId("stop", token);

/** Everybody with the address behind a key. */
async function behindKey(tx: Tx, key: string) {
  const rows = await tx.execute<{ org: string; business: string; prospect_id: string; person_id: string | null; who: string | null; stopped: boolean }>(sql`
    select o.id as org, o.name as business, x.* from (
      select organization_id, id as prospect_id, null::uuid as person_id, contact_name as who, dnd_email as stopped from outbound_prospects where md5(organization_id::text || ':' || lower(email)) = ${key.replaceAll("-", "")}
      union all select organization_id, prospect_id, id, name, dnd_email from outbound_people where md5(organization_id::text || ':' || lower(email)) = ${key.replaceAll("-", "")}) x
    join organizations o on o.id = x.organization_id`);
  return [...rows];
}

/** Nobody left with the address means nothing can be sent to it any more. */
export async function stopInfo(token: string): Promise<{ stopped: boolean; orgName: string | null } | null> {
  const key = stopKey(token);
  if (!key) return null;
  const all = await behindKey(systemDb() as unknown as Tx, key);
  return { stopped: all.every((x) => x.stopped), orgName: all[0]?.business ?? null };
}

/** Stops emails to one address, on every record that has it. */
export async function stopAddress(tx: Tx, key: string, how: "with the link" | "by email" | "by marking one as spam") {
  for (const x of (await behindKey(tx, key)).filter((r) => !r.stopped)) {
    if (x.person_id) await tx.update(outboundPeople).set({ dndEmail: true }).where(eq(outboundPeople.id, x.person_id));
    else {
      await tx.update(outboundProspects).set({ dndEmail: true }).where(eq(outboundProspects.id, x.prospect_id));
      await stopWaiting(tx, x.org, x.prospect_id, "email");
      await stoppedBy(tx, x.org, x.prospect_id, "email");
    }
    await recordActivity(tx, { organizationId: x.org, userId: null }, x.prospect_id, { kind: "consent", title: x.person_id ? `${x.who} stopped emails ${how}` : `Stopped emails ${how}` });
  }
}

export async function stopEmails(token: string): Promise<boolean> {
  const key = stopKey(token);
  if (!key) return false;
  const [first] = await behindKey(systemDb() as unknown as Tx, key);
  if (first) await withSystemTenant({ organizationId: first.org, userId: null }, (tx) => stopAddress(tx, key, "with the link"));
  if (first) scheduleEventProcessing();
  return true;
}

// ---- Trigger links ----

export const listLinks = (actor: Actor) => agencyQuery(actor, "leads.view", (tx) => tx.select({ ...getTableColumns(outboundLinks), fileName: files.filename }).from(outboundLinks).leftJoin(files, eq(files.id, outboundLinks.fileId)).where(eq(outboundLinks.organizationId, actor.organizationId)).orderBy(asc(outboundLinks.name)));

export const saveLink = defineCommand({
  name: "outbound.saveLink",
  permission: "leads.edit",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, "Name the link").max(60),
    /** The file it opens, instead of an address. */
    fileId: z.uuid().nullish(),
    url: z.string().trim().max(2000).transform((u) => (!u || /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`)).refine((u) => !u || (URL.canParse(u) && ["http:", "https:"].includes(new URL(u).protocol) && new URL(u).hostname.includes(".")), "Enter a web address"),
    tag: z.string().trim().max(40).optional().transform((t) => t?.replace(/,/g, "") || null),
  }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (!v.fileId && !v.url) throw invalid("Enter a web address or choose a file", { url: ["Enter a web address or choose a file"] });
    if (v.fileId) await assertLinkFile(tx, actor.organizationId, v.fileId);
    const to = v.fileId ? { url: "", fileId: v.fileId } : { url: v.url, fileId: null };
    if (v.id) {
      const [r] = await tx.update(outboundLinks).set({ name: v.name, ...to, tag: v.tag }).where(and(eq(outboundLinks.id, v.id), eq(outboundLinks.organizationId, actor.organizationId))).returning({ id: outboundLinks.id });
      if (!r) throw notFound("Link");
      return r;
    }
    const taken = new Set((await tx.select({ key: outboundLinks.key }).from(outboundLinks).where(eq(outboundLinks.organizationId, actor.organizationId))).map((l) => l.key));
    const base = slugify(v.name).replaceAll("-", "_").slice(0, 40) || "link";
    let key = base;
    for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
    const [r] = await tx.insert(outboundLinks).values({ organizationId: actor.organizationId, name: v.name, ...to, tag: v.tag, key, code: randomBytes(6).toString("base64url") }).returning({ id: outboundLinks.id });
    return r;
  },
});

export const deleteLink = defineCommand({
  name: "outbound.deleteLink",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.delete(outboundLinks).where(and(eq(outboundLinks.id, id), eq(outboundLinks.organizationId, actor.organizationId)));
  },
});

// ---- Opens and taps (public, no sign-in) ----

/** An emailed picture was loaded. Some mail apps load it for everyone, so an open is a hint and a tap is proof. */
export async function markOpened(messageId: string) {
  await systemDb().update(M).set({ openedAt: sql`coalesce(${M.openedAt}, now())`, openCount: sql`${M.openCount} + 1` }).where(and(eq(M.id, messageId), eq(M.status, "sent")));
}

async function clicked(m: typeof M.$inferSelect, what: { title: string; linkId: string | null; tag: string | null; url: string }) {
  await withSystemTenant({ organizationId: m.organizationId, userId: null }, async (tx) => {
    const [before] = await tx.select({ clickedAt: M.clickedAt }).from(M).where(eq(M.id, m.id)).for("update");
    await tx.update(M).set({ clickedAt: sql`coalesce(${M.clickedAt}, now())`, clickCount: sql`${M.clickCount} + 1` }).where(eq(M.id, m.id));
    const [p] = await tx.select().from(outboundProspects).where(eq(outboundProspects.id, m.prospectId)).for("update");
    if (!p) return;
    const { actor, emit } = visitorCtx(tx, m.organizationId);
    if (what.tag) await changeTags({ tx, actor, emit }, p, [what.tag]);
    // One line per message, however often they tap.
    if (!before?.clickedAt) await recordActivity(tx, actor, p.id, { kind: "click", title: what.title, detail: what.url });
    await emit({ type: "outbound.clicked", entityType: "outbound_prospect", entityId: p.id, payload: { linkId: what.linkId, messageId: m.id } });
  });
}

/** Where a tracked address in an email goes. Only addresses that were in that email are possible. */
export async function followEmailLink(messageId: string, index: number, count: boolean): Promise<string | null> {
  const [m] = await systemDb().select().from(M).where(eq(M.id, messageId));
  const url = m?.links[index];
  if (!url) return null;
  if (count) await clicked(m, { title: "Tapped a link in an email", linkId: null, tag: null, url }).catch((e) => console.error(e));
  return url;
}

/** Where a trigger link goes. Without a message id (posted on a web page, say) it only counts the tap. */
export async function followTriggerLink(code: string, messageId: string | null, count: boolean): Promise<string | null> {
  const db = systemDb();
  const [l] = await db.select().from(outboundLinks).where(eq(outboundLinks.code, code));
  const url = l && (l.fileId ? sharedFileUrl(l.fileId) : l.url);
  if (!url) return null;
  if (!count) return url;
  await db.update(outboundLinks).set({ clicks: sql`${outboundLinks.clicks} + 1` }).where(eq(outboundLinks.id, l.id));
  const [m] = messageId ? await db.select().from(M).where(and(eq(M.id, messageId), eq(M.organizationId, l.organizationId))) : [];
  if (m) await clicked(m, { title: `Tapped "${l.name}"`, linkId: l.id, tag: l.tag, url: l.fileId ? l.name : l.url }).catch((e) => console.error(e));
  return url;
}
