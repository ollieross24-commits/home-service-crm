import "server-only";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { memberships, organizations, outboundMessages, outboundPeople, outboundProspects, outboundReplies, user, webhookEvents } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { getConnection } from "@/server/integrations/credentials";
import type { OrgEmailDomain } from "@/server/integrations/email";
import { codeIn, fetchReply, testArrived, type ReplyEvent } from "@/server/integrations/email/replies";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { asksToStop, cleanLine, isAutomatic, newWords, sameSubject, textFromHtml } from "@/lib/email-reply";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { liveAgency, recordActivity, visitorCtx } from "./gate";
import { stopAddress } from "./messages";
import { mailKey } from "./people";
import { answered, theyWrote } from "./waiting";

/**
 * Email replies from prospects. What comes in is somebody else's words: it's kept as plain text, shown as text, and
 * the most it can do by itself is stop emails.
 */
const M = outboundMessages;
const Y = outboundReplies;
/** Per email. An address that ends up on a mailing list shouldn't fill the prospect's page. */
const MOST = 50;

/** Takes in one email Resend told us about. Safe to call twice with the same one. */
export async function takeReply(ev: ReplyEvent): Promise<string> {
  const db = systemDb();
  const mine = and(eq(webhookEvents.provider, "resend"), eq(webhookEvents.eventId, ev.eventId));
  const [logged] = await db.insert(webhookEvents).values({ provider: "resend", eventId: ev.eventId, type: "email.received", payload: { emailId: ev.emailId } }).onConflictDoNothing().returning({ id: webhookEvents.id });
  if (!logged) {
    const [prev] = await db.select().from(webhookEvents).where(mine);
    if (prev?.processedAt) return "duplicate";
  }
  const done = async (result: string, organizationId?: string) => {
    await db.update(webhookEvents).set({ processedAt: new Date(), organizationId: organizationId ?? null, attempts: sql`${webhookEvents.attempts} + 1` }).where(mine);
    return result;
  };

  const at = codeIn(ev.to);
  if (!at) return done("no_code");
  if (at.kind === "check") return done((await testArrived(at.code)) ? "test" : "old_test");
  const [m] = await db.select({ id: M.id, organizationId: M.organizationId, sentTo: M.sentTo }).from(M).where(eq(M.replyCode, at.code));
  if (!m) return done("unknown_code");
  const org = await liveAgency(db as unknown as Tx, m.organizationId);
  if (!org) return done("closed", m.organizationId);

  const mail = await fetchReply(ev.emailId);
  const { from, proof } = mail;
  const subject = cleanLine(mail.subject, 200);
  const body = newWords(mail.text?.trim() ? mail.text : textFromHtml(mail.html ?? ""));
  const files = mail.files.slice(0, 20).map((f) => cleanLine(f, 120)).filter(Boolean);
  const headerId = String(mail.headers["message-id"] ?? "").trim();
  // Whoever got the email is a prospect here, even when they also work at the business.
  const own = from && from !== m.sentTo ? await ownSender(org, from) : null;
  // Somebody else pretending to be us. The real one, if there is one, is in the mailbox anyway.
  if (own && proof !== "pass") return done("not_ours", org.id);
  const doubtful = proof === "fail";
  const automatic = !own && isAutomatic(mail.headers, from, subject);
  const stop = !own && !automatic && asksToStop(body);

  const out = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    // The prospect first, like everywhere else that locks one.
    const [sent] = await tx.select().from(M).where(eq(M.id, m.id));
    if (!sent) return null;
    const [p] = await tx.select().from(outboundProspects).where(eq(outboundProspects.id, sent.prospectId)).for("update");
    // Merged into another record a moment ago. Resend asks again, and by then the email has moved.
    if (!p) throw new Error("The prospect just moved");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(Y).where(eq(Y.messageId, sent.id));
    if (n >= MOST) return null;
    const known = !own && !doubtful && !!from;
    const isMain = known && p.email?.toLowerCase() === from;
    const [person] = known && !isMain ? await tx.select().from(outboundPeople).where(and(eq(outboundPeople.prospectId, p.id), sql`lower(${outboundPeople.email}) = ${from}`)).limit(1) : [];
    const name = own ? own.name : ((isMain ? p.contactName : person?.name) ?? mail.name);
    const [row] = await tx
      .insert(Y)
      .values({ organizationId: org.id, prospectId: p.id, messageId: sent.id, providerId: ev.emailId, fromEmail: from || null, fromName: name, subject: subject || null, body, automatic, mine: !!own, doubtful, files, headerId: /^<[\x21-\x3b\x3d\x3f-\x7e]{3,400}>$/.test(headerId) ? headerId : null })
      .onConflictDoNothing()
      .returning({ id: Y.id });
    if (!row) return null;
    if (own) {
      await answered(tx, org.id, { prospectId: p.id });
      await recordActivity(tx, { organizationId: org.id, userId: own.userId }, p.id, { kind: "email", title: `${own.name} answered from their own mailbox`, detail: body || null });
      return { p, sent, title: null };
    }
    if (automatic) return { p, sent, title: null };

    // Anybody can write any name in an email. Only people on file go by name alone.
    const who = isMain || person ? (name ?? from) : [name, from && `(${from})`].filter(Boolean).join(" ") || "Somebody";
    const { actor, emit } = visitorCtx(tx, org.id);
    if (stop) {
      // Whoever got the email and whoever answered: a forwarded one is often answered by somebody else.
      for (const a of new Set([sent.sentTo, doubtful ? null : from].filter((x): x is string => !!x))) await stopAddress(tx, mailKey(org.id, a), "by email");
      return { p, sent, title: `${who} asked to stop getting emails` };
    }
    // Writing first counts as asking (CASL gives six months), so a person can answer them.
    const asked = { consentBasis: "inquiry", consentNote: "They emailed us", consentAt: new Date() };
    if (isMain && !p.consentBasis) await tx.update(outboundProspects).set(asked).where(eq(outboundProspects.id, p.id));
    if (person && !person.consentBasis) await tx.update(outboundPeople).set(asked).where(eq(outboundPeople.id, person.id));
    await theyWrote(tx, org.id, p.id);
    await recordActivity(tx, actor, p.id, { kind: "email", title: `${who} replied by email${doubtful ? ", sender not confirmed" : ""}`, detail: body || null });
    await emit({ type: "outbound.replied", entityType: "outbound_prospect", entityId: p.id, payload: { channel: "email", messageId: sent.id } });
    return { p, sent, title: isMain || person ? `${who} at ${p.company} answered your email` : `${who} answered your email to ${p.company}` };
  });
  if (!out) return done("skipped", org.id);
  scheduleEventProcessing();
  if (out.title) {
    const note = { type: "outbound.reply", title: out.title.slice(0, 200), body: cleanLine(body, 140), link: `/outbound/prospects/${out.p.id}` };
    // Whoever wrote it, as long as they still work here.
    const to = out.sent.userId ?? out.p.ownerId;
    const [still] = to ? await db.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, org.id), eq(memberships.userId, to), eq(memberships.status, "active"))) : [];
    await (still ? notifyUser(org.id, still.id, note) : notifyMembersWithPermission(org.id, "leads.edit", note)).catch((e) => console.error(e));
  }
  return done(own ? "ours" : automatic ? "automatic" : stop ? "stopped" : "received", org.id);
}

/** Whether an address is the business's own. Pressing "Reply all" in a mailbox sends Squall a copy of our side too. */
async function ownSender(org: typeof organizations.$inferSelect, from: string): Promise<{ name: string; userId: string | null } | null> {
  const [who] = await systemDb().select({ id: user.id, name: user.name }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).where(and(eq(memberships.organizationId, org.id), eq(memberships.status, "active"), sql`lower(${user.email}) = ${from}`));
  if (who) return { name: who.name, userId: who.id };
  const [gmail, domain] = await Promise.all([getConnection<{ email?: string }>(org.id, "gmail").catch(() => null), getConnection<OrgEmailDomain>(org.id, "email_domain").catch(() => null)]);
  const ours = [org.email, gmail?.meta.email, domain && `${domain.meta.local}@${domain.meta.domain}`];
  return ours.some((a) => a?.toLowerCase() === from) ? { name: org.name, userId: null } : null;
}

/** Headers that put an answer in the same conversation in their mail app, when it answers something they wrote. */
export async function threadHeaders(tx: Tx, organizationId: string, prospectId: string, to: string, subject: string): Promise<Record<string, string>> {
  const rows = await tx.select({ headerId: Y.headerId, subject: Y.subject }).from(Y).where(and(eq(Y.organizationId, organizationId), eq(Y.prospectId, prospectId), eq(Y.fromEmail, to.toLowerCase()), eq(Y.automatic, false), eq(Y.doubtful, false), isNotNull(Y.headerId))).orderBy(desc(Y.createdAt)).limit(20);
  const id = rows.find((r) => r.subject && sameSubject(r.subject, subject))?.headerId;
  return id ? { "In-Reply-To": id, References: id } : {};
}
