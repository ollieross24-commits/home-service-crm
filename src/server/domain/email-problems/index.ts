import "server-only";
import { z } from "zod";
import { and, eq, or, sql } from "drizzle-orm";
import { memberships, outboundEmails, outboundMessages, outboundProspects, webhookEvents } from "@/server/db/schema";
import { systemDb, withSystemTenant } from "@/server/db/client";
import type { ProblemKind } from "@/lib/email-problems";
import { accountEmail } from "@/server/integrations/email";
import type { ProblemEvent } from "@/server/integrations/email/hook";
import { markAddress, retryAddress } from "@/server/integrations/email/problems";
import { scheduleEventProcessing } from "@/server/events/schedule";
import type { Actor } from "../_core/actor";
import { query } from "../_core/command";
import { notFound } from "../_core/errors";
import { getCustomerProfile } from "../customers";
import { notifyAboutProspect, notifyMembersWithPermission } from "../notifications";
import { agencyQuery, getProspect, recordActivity, visitorCtx } from "../outbound/gate";
import { stopAddress } from "../outbound/messages";
import { mailKey } from "../outbound/people";

/**
 * Emails that came back or were marked as spam. Resend tells us, for everything that goes out through Squall's Resend
 * account. What a business's own Gmail sends comes back to that mailbox, and Squall never hears about it.
 */
const E = outboundEmails;
const M = outboundMessages;
/** What's worse stays: marked as spam after it came back is news, the other way round isn't. */
const WEIGHT: Record<ProblemKind, number> = { later: 1, bounced: 2, spam: 3 };

/** Takes in one notice. Safe to call twice with the same one. */
export async function takeEmailProblem(ev: ProblemEvent): Promise<string> {
  const db = systemDb();
  const mine = and(eq(webhookEvents.provider, "resend"), eq(webhookEvents.eventId, ev.eventId));
  const [logged] = await db.insert(webhookEvents).values({ provider: "resend", eventId: ev.eventId, type: `email.${ev.kind}`, payload: { emailId: ev.emailId } }).onConflictDoNothing().returning({ id: webhookEvents.id });
  if (!logged) {
    const [prev] = await db.select().from(webhookEvents).where(mine);
    if (prev?.processedAt) return "duplicate";
  }
  const done = async (result: string, organizationId?: string | null) => {
    await db.update(webhookEvents).set({ processedAt: new Date(), organizationId: organizationId ?? null, attempts: sql`${webhookEvents.attempts} + 1` }).where(mine);
    return result;
  };

  const ours = z.uuid().safeParse(ev.ours).data;
  const [mail] = ours || ev.emailId ? await db.select().from(E).where(or(ours ? eq(E.id, ours) : undefined, ev.emailId ? eq(E.providerMessageId, ev.emailId) : undefined)).limit(1) : [];
  // The same Resend account can also send for something that isn't Squall.
  if (!mail) return done("unknown_email");
  const address = mail.toAddress.trim().toLowerCase();
  if (!ev.to.some((a) => a.trim().toLowerCase() === address)) return done("other_address", mail.organizationId);
  // One email can bring several notices. The first says it all, and a late one may not undo "Try this address again".
  if (mail.status === "bounced" && ev.kind !== "spam") return done("again", mail.organizationId);
  await db.update(E).set({ error: ev.reason, ...(ev.kind === "bounced" ? { status: "bounced" as const } : {}) }).where(eq(E.id, mail.id));
  const org = mail.organizationId;
  // An alert to staff says nothing about whether a customer with that address wants an invoice.
  if (!org || accountEmail(mail.category)) return done("noted", org);

  const sent = await withSystemTenant({ organizationId: org, userId: null }, async (tx) => {
    if (ev.kind !== "later") await markAddress(tx, org, address, ev);
    if (ev.kind === "spam") await stopAddress(tx, mailKey(org, address), "by marking one as spam");
    if (mail.entityType !== "outbound_message" || !mail.entityId) return null;
    const [m] = await tx.select().from(M).where(and(eq(M.id, mail.entityId), eq(M.organizationId, org))).for("update");
    if (!m || WEIGHT[ev.kind] <= (WEIGHT[m.problem as ProblemKind] ?? 0)) return null;
    await tx.update(M).set({ problem: ev.kind, problemNote: ev.reason }).where(eq(M.id, m.id));
    const [p] = await tx.select().from(outboundProspects).where(eq(outboundProspects.id, m.prospectId));
    if (!p) return null;
    const { actor, emit } = visitorCtx(tx, org);
    if (ev.kind !== "spam") await recordActivity(tx, actor, p.id, { kind: "email", title: `An email to ${address} came back`, detail: ev.reason });
    if (ev.kind === "bounced") await emit({ type: "outbound.email_bounced", entityType: "outbound_prospect", entityId: p.id, payload: { messageId: m.id } });
    return { m, p };
  });
  if (sent) scheduleEventProcessing();
  await tell(org, mail, ev, sent).catch((e) => console.error(e));
  return done(ev.kind, org);
}

/** Whoever is waiting for an answer to it should know it never arrived. Not for every email of a bulk one. */
async function tell(org: string, mail: typeof E.$inferSelect, ev: ProblemEvent, sent: { m: typeof M.$inferSelect; p: typeof outboundProspects.$inferSelect } | null) {
  const what = ev.kind === "spam" ? "was marked as spam" : "came back";
  const type = "email.problem";
  if (sent) {
    if (!["manual", "proposal", "booking"].includes(sent.m.source)) return;
    const to = sent.m.userId ?? sent.p.ownerId;
    const [still] = to ? await systemDb().select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, org), eq(memberships.userId, to), eq(memberships.status, "active"))) : [];
    return notifyAboutProspect(org, sent.p.id, still?.id, "leads.edit", { type, title: `Your email to ${sent.p.company} ${what}`.slice(0, 200), body: ev.reason, link: `/outbound/prospects/${sent.p.id}` });
  }
  const doc = mail.entityType === "invoice" ? (["invoices.view", "invoices"] as const) : mail.entityType === "estimate" ? (["estimates.view", "estimates"] as const) : null;
  if (doc && mail.entityId) await notifyMembersWithPermission(org, doc[0], { type, title: `"${mail.subject}" ${what}`.slice(0, 200), body: `It went to ${mail.toAddress}. ${ev.reason}`, link: `/${doc[1]}/${mail.entityId}` });
}

/** Lets emails go to a prospect's address again. */
export async function retryProspectEmail(actor: Actor, id: string) {
  const p = await agencyQuery(actor, "leads.edit", (tx) => getProspect(tx, actor, z.uuid().parse(id)));
  if (!p.email) return;
  await retryAddress(actor.organizationId, p.email);
  await agencyQuery(actor, "leads.edit", (tx) => recordActivity(tx, actor, p.id, { kind: "email", title: `Emails to ${p.email} are allowed again` }));
}

/** The same for a customer. */
export async function retryCustomerEmail(actor: Actor, id: string) {
  await query(actor, "customers.edit", async () => null);
  const c = await getCustomerProfile(actor, z.uuid().parse(id));
  if (c.mergedIntoId !== null) throw notFound("Customer");
  if (c.customer.email) await retryAddress(actor.organizationId, c.customer.email);
}
