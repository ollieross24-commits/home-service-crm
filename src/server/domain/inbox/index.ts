import "server-only";
import { ensureQuoNumbers, quoKeyFor } from "@/server/integrations/sms/quo-connect";
import { z } from "zod";
import { and, asc, desc, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { CARD_KINDS } from "@/lib/chat-cards";
import { resolveCard } from "./cards";
import { chatChannels, chatMembers, chatMessages, conversationNotes, conversations, customers, leads, memberships, messageTemplates, messages, messagingNumbers, organizations, outboundProspects, roles, user, webhookEvents } from "@/server/db/schema";
import { hasPermission } from "@/server/auth/permissions";
import { smsProvider, type SmsEvent } from "@/server/integrations/sms";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { normalizePhone, toE164 } from "@/lib/phone";
import { assertTheirs, defineCommand, query } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { forbidden, invalid, notFound, precondition, type Result } from "../_core/errors";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { alertMentioned } from "../notifications/mentions";
import { teamThatSees } from "../outbound/seen-by";
import { findMentions } from "@/lib/mentions";

export const STOP_WORDS = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|arret|arrêt)\s*[.!]*\s*$/i;
export const START_WORDS = /^\s*(start|unstop|yes)\s*[.!]*\s*$/i;
export const preview = (s: string) => (s.length > 140 ? `${s.slice(0, 137)}…` : s);

// ---------- Numbers (settings) ----------

export async function listNumbers(actor: Actor) {
  return query(actor, ["settings.view", "inbox.view"], (tx) => tx.select().from(messagingNumbers).where(eq(messagingNumbers.organizationId, actor.organizationId)).orderBy(asc(messagingNumbers.createdAt)));
}

export const saveNumber = defineCommand({
  name: "inbox.saveNumber",
  permission: "settings.manage",
  input: z.object({ id: z.uuid().optional(), phone: z.string(), providerNumberId: z.string().trim().max(60).optional().transform((v) => v || null), label: z.string().trim().max(60).optional().transform((v) => v || null), active: z.boolean().default(true) }),
  run: async ({ tx, actor }, input) => {
    const e164 = toE164(input.phone);
    if (!e164) throw invalid("Enter a 10-digit phone number", { phone: ["Enter a 10-digit phone number"] });
    const values = { organizationId: actor.organizationId, provider: "quo", e164, providerNumberId: input.providerNumberId, label: input.label, active: input.active };
    if (input.id) {
      const [r] = await tx.update(messagingNumbers).set(values).where(and(eq(messagingNumbers.id, input.id), eq(messagingNumbers.organizationId, actor.organizationId))).returning({ id: messagingNumbers.id });
      if (!r) throw notFound("Number");
      return r;
    }
    const [r] = await tx.insert(messagingNumbers).values(values).returning({ id: messagingNumbers.id });
    return r;
  },
});

// ---------- Conversations ----------

export type ConversationFilter = "open" | "unread" | "mine" | "closed" | "all";

export async function listConversations(actor: Actor, f: { filter?: ConversationFilter; q?: string } = {}) {
  return query(actor, "inbox.view", (tx) => {
    const q = f.q?.trim();
    const digits = q ? normalizePhone(q) ?? q.replace(/\D/g, "") : "";
    return tx
      .select({ c: conversations, customerName: customers.displayName, assigneeName: user.name })
      .from(conversations)
      .leftJoin(customers, eq(customers.id, conversations.customerId))
      .leftJoin(user, eq(user.id, conversations.assignedTo))
      .where(
        and(
          eq(conversations.organizationId, actor.organizationId),
          f.filter === "closed" ? eq(conversations.status, "closed") : f.filter === "all" ? undefined : eq(conversations.status, "open"),
          f.filter === "unread" ? gt(conversations.unreadCount, 0) : undefined,
          f.filter === "mine" ? eq(conversations.assignedTo, actor.userId!) : undefined,
          q ? or(ilike(customers.displayName, `%${q}%`), ilike(conversations.contactName, `%${q}%`), digits.length >= 3 ? or(and(eq(conversations.channel, "sms"), ilike(conversations.contactPhone, `%${digits}%`)), ilike(conversations.visitorPhone, `%${digits}%`)) : undefined, ilike(conversations.visitorEmail, `%${q}%`), ilike(conversations.lastMessagePreview, `%${q}%`)) : undefined,
        ),
      )
      .orderBy(sql`${conversations.lastMessageAt} desc nulls last`)
      .limit(100);
  });
}

export async function unreadConversationCount(actor: Actor) {
  if (!can(actor, "inbox.view")) return 0;
  return query(actor, null, async (tx) => {
    const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(conversations).where(and(eq(conversations.organizationId, actor.organizationId), eq(conversations.status, "open"), gt(conversations.unreadCount, 0)));
    return r.n;
  });
}

export async function getConversation(actor: Actor, id: string) {
  return query(actor, "inbox.view", async (tx) => {
    const [row] = await tx
      .select({ c: conversations, customer: { id: customers.id, displayName: customers.displayName, smsOptIn: customers.smsOptIn, email: customers.email }, prospect: { id: outboundProspects.id, company: outboundProspects.company, dndSms: outboundProspects.dndSms }, assigneeName: user.name })
      .from(conversations)
      .leftJoin(customers, eq(customers.id, conversations.customerId))
      .leftJoin(outboundProspects, eq(outboundProspects.id, conversations.prospectId))
      .leftJoin(user, eq(user.id, conversations.assignedTo))
      .where(and(eq(conversations.id, id), eq(conversations.organizationId, actor.organizationId)));
    if (!row) throw notFound("Conversation");
    const msgs = await tx
      .select({ m: messages, senderName: user.name })
      .from(messages)
      .leftJoin(user, eq(user.id, messages.sentBy))
      .where(eq(messages.conversationId, id))
      .orderBy(desc(messages.createdAt))
      .limit(500);
    const notes = await tx
      .select({ n: conversationNotes, who: user.name })
      .from(conversationNotes)
      .leftJoin(user, eq(user.id, conversationNotes.userId))
      .where(eq(conversationNotes.conversationId, id))
      .orderBy(desc(conversationNotes.createdAt))
      .limit(200);
    return { ...row, messages: msgs.reverse(), notes: notes.reverse() };
  });
}

/** A note between teammates inside a conversation. The other side never gets it. */
export const addConversationNote = defineCommand({
  name: "inbox.addNote",
  permission: "inbox.send",
  input: z.object({ conversationId: z.uuid(), body: z.string().trim().min(1, "Write a note").max(5000) }),
  run: async ({ tx, actor }, v) => {
    const [c] = await tx
      .select({ c: conversations, customer: customers.displayName, company: outboundProspects.company })
      .from(conversations)
      .leftJoin(customers, eq(customers.id, conversations.customerId))
      .leftJoin(outboundProspects, eq(outboundProspects.id, conversations.prospectId))
      .where(and(eq(conversations.id, v.conversationId), eq(conversations.organizationId, actor.organizationId)));
    if (!c) throw notFound("Conversation");
    const [n] = await tx.insert(conversationNotes).values({ organizationId: actor.organizationId, conversationId: c.c.id, userId: actor.userId, body: v.body }).returning({ id: conversationNotes.id });
    const sees = await teamThatSees(actor.organizationId, c.c.prospectId);
    const about = c.customer ?? c.company ?? c.c.contactName ?? (c.c.channel === "web" ? "a website chat" : c.c.contactPhone);
    return { id: n.id, missed: await alertMentioned(actor, v.body, { about, link: `/inbox/${c.c.id}`, opens: (m) => m.may("inbox.view") && sees(m.userId) }) };
  },
});

export const deleteConversationNote = defineCommand({
  name: "inbox.deleteNote",
  permission: "inbox.send",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    const [n] = await tx.select().from(conversationNotes).where(and(eq(conversationNotes.id, id), eq(conversationNotes.organizationId, actor.organizationId)));
    if (!n) throw notFound("Note");
    if (n.userId !== actor.userId && !can(actor, "team.manage")) throw forbidden();
    await tx.delete(conversationNotes).where(eq(conversationNotes.id, n.id));
    return { conversationId: n.conversationId };
  },
});

export const markConversationRead = defineCommand({
  name: "inbox.markRead",
  permission: "inbox.view",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.update(conversations).set({ unreadCount: 0 }).where(and(eq(conversations.id, input.id), eq(conversations.organizationId, actor.organizationId), gt(conversations.unreadCount, 0)));
  },
});

export const updateConversation = defineCommand({
  name: "inbox.updateConversation",
  permission: "inbox.send",
  input: z.object({ id: z.uuid(), status: z.enum(["open", "closed"]).optional(), assignedTo: z.union([z.uuid(), z.literal(""), z.null()]).optional(), customerId: z.union([z.uuid(), z.null()]).optional() }),
  run: async ({ tx, actor, emit }, input) => {
    const [c] = await tx.select().from(conversations).where(and(eq(conversations.id, input.id), eq(conversations.organizationId, actor.organizationId)));
    if (!c) throw notFound("Conversation");
    const set: Partial<typeof conversations.$inferInsert> = {};
    if (input.status) set.status = input.status;
    if (input.assignedTo !== undefined) {
      const to = input.assignedTo || null;
      if (to) {
        const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, to), eq(memberships.status, "active")));
        if (!m) throw invalid("Choose an active team member");
      }
      set.assignedTo = to;
    }
    if (input.customerId !== undefined) set.customerId = input.customerId;
    if (set.status === "closed" && c.prospectId) {
      const { answered } = await import("../outbound/waiting");
      await answered(tx, actor.organizationId, { prospectId: c.prospectId });
    }
    if (Object.keys(set).length) await tx.update(conversations).set(set).where(eq(conversations.id, c.id));
    if (set.assignedTo && set.assignedTo !== actor.userId && set.assignedTo !== c.assignedTo) {
      await emit({ type: "conversation.assigned", entityType: "conversation", entityId: c.id, payload: { assignedTo: set.assignedTo } });
      await notifyUser(actor.organizationId, set.assignedTo, { type: "conversation.assigned", title: `${actor.userName} assigned you a conversation`, body: c.contactName ?? (c.channel === "web" ? "Website chat" : c.contactPhone), link: `/inbox/${c.id}` });
    }
  },
});

async function ensureConversation(tx: Tx, orgId: string, phone: string, hints: { customerId?: string | null; name?: string | null }) {
  const { prospectByPhone } = await import("../outbound/messages");
  const [existing] = await tx.select().from(conversations).where(and(eq(conversations.organizationId, orgId), eq(conversations.channel, "sms"), eq(conversations.contactPhone, phone)));
  if (existing) {
    if (!existing.customerId && hints.customerId) await tx.update(conversations).set({ customerId: hints.customerId }).where(eq(conversations.id, existing.id));
    // A number first seen in the inbox can become a prospect later.
    const late = existing.customerId || hints.customerId || existing.prospectId ? null : await prospectByPhone(tx, orgId, normalizePhone(phone)!);
    if (late) await tx.update(conversations).set({ prospectId: late.id, contactName: existing.contactName ?? late.contactName ?? late.company }).where(eq(conversations.id, existing.id));
    return { ...existing, customerId: existing.customerId ?? hints.customerId ?? null, prospectId: existing.prospectId ?? late?.id ?? null };
  }
  let customerId = hints.customerId ?? null;
  let name = hints.name ?? null;
  let leadId: string | null = null;
  let prospectId: string | null = null;
  const digits = normalizePhone(phone)!;
  if (!customerId) {
    const [cust] = await tx
      .select({ id: customers.id, name: customers.displayName })
      .from(customers)
      .where(and(eq(customers.organizationId, orgId), eq(customers.phoneNormalized, digits), isNull(customers.deletedAt), isNull(customers.mergedIntoId)))
      .orderBy(asc(customers.createdAt))
      .limit(1);
    if (cust) {
      customerId = cust.id;
      name ??= cust.name;
    } else {
      const [lead] = await tx.select({ id: leads.id, name: leads.displayName }).from(leads).where(and(eq(leads.organizationId, orgId), eq(leads.phoneNormalized, digits))).orderBy(desc(leads.createdAt)).limit(1);
      if (lead) {
        leadId = lead.id;
        name ??= lead.name;
      } else {
        const p = await prospectByPhone(tx, orgId, digits);
        prospectId = p?.id ?? null;
        name ??= p?.contactName ?? p?.company ?? null;
      }
    }
  }
  const [c] = await tx
    .insert(conversations)
    .values({ organizationId: orgId, channel: "sms", contactPhone: phone, contactName: name, customerId, leadId, prospectId })
    .onConflictDoUpdate({ target: [conversations.organizationId, conversations.channel, conversations.contactPhone], set: { updatedAt: new Date() } })
    .returning();
  return c;
}

const sendInput = z
  .object({
    conversationId: z.uuid().optional(),
    customerId: z.uuid().optional(),
    phone: z.string().optional(),
    body: z.string().trim().min(1, "Write a message").max(1600, "Keep it under 1,600 characters"),
    category: z.string().max(40).default("manual"),
  })
  .refine((v) => v.conversationId || v.customerId || v.phone, { message: "Choose who to text", path: ["phone"] });

const recordOutbound = defineCommand({
  name: "inbox.sendSms",
  permission: "inbox.send",
  input: sendInput,
  run: async ({ tx, actor, emit }, input) => {
    let conv: typeof conversations.$inferSelect | undefined;
    if (input.conversationId) {
      [conv] = await tx.select().from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.organizationId, actor.organizationId)));
      if (!conv) throw notFound("Conversation");
    } else {
      let phone = input.phone ? toE164(input.phone) : null;
      let name: string | null = null;
      if (input.customerId) {
        const [cust] = await tx.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId)));
        if (!cust) throw notFound("Customer");
        phone ??= toE164(cust.phone);
        name = cust.displayName;
      }
      if (!phone) throw invalid("That isn't a valid mobile number", { phone: ["Enter a 10-digit number"] });
      conv = await ensureConversation(tx, actor.organizationId, phone, { customerId: input.customerId, name });
    }
    if (conv.channel !== "sms") throw invalid("This is a website chat. Answer it in the chat, or start a text to their number.");
    if (conv.customerId) {
      const [cust] = await tx.select({ smsOptIn: customers.smsOptIn }).from(customers).where(eq(customers.id, conv.customerId));
      if (cust && !cust.smsOptIn) throw precondition("This customer has opted out of texts (replied STOP). They need to text START to opt back in.");
    }
    const { prospectByPhone } = await import("../outbound/messages");
    const prospect = await prospectByPhone(tx, actor.organizationId, normalizePhone(conv.contactPhone)!);
    await assertTheirs(tx, actor, [conv.prospectId, prospect?.id], "Somebody else on your team is working with that number.");
    if (prospect?.dndSms) throw precondition("This prospect asked not to be texted. They need to text START to change that.");
    // Somebody who is neither a customer nor a prospect has no record to mark, so what they last asked for is read from the conversation.
    if (!conv.customerId && !prospect) {
      const said = await tx.select({ body: messages.body }).from(messages).where(and(eq(messages.conversationId, conv.id), eq(messages.direction, "inbound"))).orderBy(desc(messages.createdAt)).limit(100);
      const last = said.find((m) => STOP_WORDS.test(m.body) || START_WORDS.test(m.body));
      if (last && STOP_WORDS.test(last.body)) throw precondition("They replied STOP, so they can't be texted. They need to text START to change that.");
    }
    // The number this conversation already uses, when it's still active; otherwise the business's first active number
    // (a conversation can point at a number that was later disconnected or re-added).
    const activeNumbers = await tx
      .select()
      .from(messagingNumbers)
      .where(and(eq(messagingNumbers.organizationId, actor.organizationId), eq(messagingNumbers.active, true)))
      .orderBy(asc(messagingNumbers.createdAt));
    const num = activeNumbers.find((n) => n.id === conv.numberId) ?? activeNumbers[0];
    const [m] = await tx
      .insert(messages)
      .values({ organizationId: actor.organizationId, conversationId: conv.id, direction: "outbound", body: input.body, status: "queued", provider: "quo", sentBy: actor.userId, category: input.category })
      .returning({ id: messages.id });
    await tx.update(conversations).set({ lastMessageAt: new Date(), lastMessagePreview: preview(input.body), unreadCount: 0, numberId: num?.id ?? null }).where(eq(conversations.id, conv.id));
    await emit({ type: "sms.queued", entityType: "message", entityId: m.id, payload: { conversationId: conv.id, category: input.category } });
    // A person wrote this to a prospect, so they've had their answer once it's out.
    const answers = prospect && input.category === "manual" ? normalizePhone(conv.contactPhone) : null;
    return { messageId: m.id, conversationId: conv.id, to: conv.contactPhone, from: num?.e164 ?? null, fromNumberId: num?.providerNumberId ?? null, body: input.body, answers };
  },
});

export type SendSmsResult = { messageId: string; conversationId: string; status: "sent" | "queued" | "not_sent" | "failed"; error?: string };

/**
 * Records the message, then hands it to Quo. When Quo or a business number isn't set up the message is kept
 * with status `not_sent` and the reason — it's never shown as sent.
 */
export async function sendSms(actor: Actor, raw: z.input<typeof sendInput>): Promise<Result<SendSmsResult>> {
  // Quo is connected but its numbers never reached this business (or were deactivated): pull them in before sending.
  await ensureQuoNumbers(actor.organizationId, actor.userId).catch(() => null);
  const rec = await recordOutbound(actor, raw);
  if (!rec.ok) return rec;
  const { messageId, conversationId, to, from, fromNumberId, body, answers } = rec.data;
  const db = systemDb();
  const provider = smsProvider();
  const fail = async (status: "not_sent" | "failed", error: string) => {
    await db.update(messages).set({ status, error }).where(eq(messages.id, messageId));
    if (status === "failed") await tellTextFailed(actor.organizationId, messageId);
    return { ok: true as const, data: { messageId, conversationId, status, error } };
  };
  const [org] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
  if (org?.settings.demo) return fail("not_sent", "This is a demo business, so texts are recorded but not sent.");
  // The business's own Quo account when it connected one; the platform-wide key otherwise (and in tests, the fake).
  const apiKey = provider.name === "quo" ? await quoKeyFor(actor.organizationId) : null;
  if (!apiKey && !provider.isConfigured()) return fail("not_sent", "Quo isn't connected. Connect it under Settings → Integrations.");
  if (!from) return fail("not_sent", "No business number is set up for texting. Add your Quo number under Settings → Integrations.");
  try {
    const r = await provider.send({ from, fromNumberId, to, body, apiKey: apiKey ?? undefined });
    await db.update(messages).set({ status: r.status, providerMessageId: r.providerMessageId, provider: provider.name }).where(eq(messages.id, messageId));
    if (answers) {
      const { answered } = await import("../outbound/waiting");
      await withSystemTenant({ organizationId: actor.organizationId, userId: null }, (tx) => answered(tx, actor.organizationId, { phone: answers })).catch((e) => console.error(e));
    }
    return { ok: true, data: { messageId, conversationId, status: r.status } };
  } catch (e) {
    return fail("failed", e instanceof Error ? e.message : String(e));
  }
}

/** Lets a workflow act on it. Never in the way of the text itself. */
async function tellTextFailed(organizationId: string, messageId: string) {
  const { textFailed } = await import("../outbound/waiting");
  await withSystemTenant({ organizationId, userId: null }, (tx) => textFailed(tx, organizationId, messageId)).catch((e) => console.error(e));
  scheduleEventProcessing();
}

// ---------- Inbound (webhook) ----------

/** Processes one provider event exactly once. Returns what happened, for the webhook response and tests. */
export async function handleSmsEvent(provider: string, ev: SmsEvent, payload: unknown, onlyOrg?: string): Promise<string> {
  // A business's own webhook may only touch that business's numbers and messages.
  const mine = <T,>(col: T) => (onlyOrg ? eq(col as never, onlyOrg) : undefined);
  const db = systemDb();
  const [logged] = await db.insert(webhookEvents).values({ provider, eventId: ev.eventId, type: ev.kind === "ignored" ? ev.type : ev.kind, payload: payload as object }).onConflictDoNothing().returning({ id: webhookEvents.id });
  if (!logged) {
    const [prev] = await db.select().from(webhookEvents).where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, ev.eventId)));
    if (prev?.processedAt) return "duplicate";
  }
  const done = async (result: string, orgId?: string) => {
    await db
      .update(webhookEvents)
      .set({ processedAt: new Date(), organizationId: orgId ?? null, attempts: sql`${webhookEvents.attempts} + 1` })
      .where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, ev.eventId)));
    return result;
  };
  if (ev.kind === "ignored") return done("ignored");
  if (ev.kind === "status") {
    const [was] = await db.select({ status: messages.status }).from(messages).where(and(eq(messages.provider, provider), eq(messages.providerMessageId, ev.providerMessageId), mine(messages.organizationId)));
    const [m] = await db
      .update(messages)
      .set({ status: ev.status, error: ev.error ?? null, deliveredAt: ev.status === "delivered" ? new Date() : undefined })
      .where(and(eq(messages.provider, provider), eq(messages.providerMessageId, ev.providerMessageId), mine(messages.organizationId)))
      .returning({ id: messages.id, org: messages.organizationId });
    if (m && ev.status === "failed" && was?.status !== "failed") await tellTextFailed(m.org, m.id);
    return done(m ? "status_updated" : "unknown_message", m?.org);
  }

  if (ev.kind === "call_text") {
    const { attachCallText } = await import("../lead-response");
    return done(await attachCallText(ev.callId, { transcript: ev.transcript, summary: ev.summary }, onlyOrg), onlyOrg);
  }
  if (ev.kind === "call") {
    const callTo = toE164(ev.to);
    const callFrom = toE164(ev.from);
    if (!callTo || !callFrom) return done("bad_number");
    // An incoming call lands on the business number; a call the business made goes out from it.
    const ours = ev.direction === "incoming" ? callTo : callFrom;
    const [line] = await db.select().from(messagingNumbers).where(and(eq(messagingNumbers.provider, provider), eq(messagingNumbers.e164, ours), eq(messagingNumbers.active, true), mine(messagingNumbers.organizationId)));
    if (!line) return done("unknown_number");
    const lr = await import("../lead-response");
    if (ev.direction === "outgoing") {
      await lr.cancelMissedCallFor(line.organizationId, callTo);
      return done("callback", line.organizationId);
    }
    if (!ev.missed && !ev.ai) return done("answered", line.organizationId);
    return done(await lr.recordMissedCall(line.organizationId, { callId: ev.callId, from: callFrom, to: callTo, at: ev.at, voicemail: ev.voicemail, ai: ev.ai }), line.organizationId);
  }

  const to = toE164(ev.to);
  const from = toE164(ev.from);
  if (!to || !from) return done("bad_number");
  const [num] = await db.select().from(messagingNumbers).where(and(eq(messagingNumbers.provider, provider), eq(messagingNumbers.e164, to), eq(messagingNumbers.active, true), mine(messagingNumbers.organizationId)));
  if (!num) return done("unknown_number");

  const out = await withSystemTenant({ organizationId: num.organizationId, userId: null }, async (tx) => {
    const conv = await ensureConversation(tx, num.organizationId, from, {});
    const [m] = await tx
      .insert(messages)
      .values({ organizationId: num.organizationId, conversationId: conv.id, direction: "inbound", body: ev.body, media: ev.media, status: "received", provider, providerMessageId: ev.providerMessageId, createdAt: ev.at })
      .onConflictDoNothing()
      .returning({ id: messages.id });
    if (!m) return null;
    await tx
      .update(conversations)
      .set({ lastMessageAt: ev.at, lastMessagePreview: preview(ev.body || (ev.media.length ? "📷 Photo" : "")), unreadCount: sql`${conversations.unreadCount} + 1`, status: "open", numberId: conv.numberId ?? num.id })
      .where(eq(conversations.id, conv.id));
    let consent: "opted_out" | "opted_in" | null = null;
    if (conv.customerId && STOP_WORDS.test(ev.body)) consent = "opted_out";
    else if (conv.customerId && START_WORDS.test(ev.body)) consent = "opted_in";
    if (consent) await tx.update(customers).set({ smsOptIn: consent === "opted_in" }).where(eq(customers.id, conv.customerId!));
    const { prospectTexted } = await import("../outbound/messages");
    await prospectTexted(tx, num.organizationId, normalizePhone(from)!, ev.body, STOP_WORDS.test(ev.body) ? "stop" : START_WORDS.test(ev.body) ? "start" : null);
    await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload)
      values (${num.organizationId}, 'sms.received', 'conversation', ${conv.id}, ${JSON.stringify({ messageId: m.id, consent })}::jsonb)`);
    return { conv, consent };
  });
  scheduleEventProcessing();
  if (!out) return done("duplicate", num.organizationId);
  const who = out.conv.contactName ?? out.conv.contactPhone;
  if (out.conv.assignedTo) await notifyUser(num.organizationId, out.conv.assignedTo, { type: "sms.received", title: `Text from ${who}`, body: preview(ev.body), link: `/inbox/${out.conv.id}` });
  else await notifyMembersWithPermission(num.organizationId, "inbox.send", { type: "sms.received", title: `Text from ${who}`, body: preview(ev.body), link: `/inbox/${out.conv.id}` }, { aboutProspect: out.conv.prospectId });
  return done(out.consent ?? "received", num.organizationId);
}

// ---------- Saved replies ----------

export async function listTemplates(actor: Actor) {
  return query(actor, "inbox.view", (tx) => tx.select().from(messageTemplates).where(eq(messageTemplates.organizationId, actor.organizationId)).orderBy(asc(messageTemplates.name)));
}

export const saveTemplate = defineCommand({
  name: "inbox.saveTemplate",
  permission: "inbox.send",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(60), body: z.string().trim().min(1).max(1600) }),
  run: async ({ tx, actor }, input) => {
    if (input.id) {
      await tx.update(messageTemplates).set({ name: input.name, body: input.body }).where(and(eq(messageTemplates.id, input.id), eq(messageTemplates.organizationId, actor.organizationId)));
      return { id: input.id };
    }
    const [r] = await tx.insert(messageTemplates).values({ organizationId: actor.organizationId, name: input.name, body: input.body }).returning({ id: messageTemplates.id });
    return r;
  },
});

export const deleteTemplate = defineCommand({
  name: "inbox.deleteTemplate",
  permission: "inbox.send",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(messageTemplates).where(and(eq(messageTemplates.id, input.id), eq(messageTemplates.organizationId, actor.organizationId)));
  },
});

// ---------- Team chat ----------

/** Every org gets a #general channel that all members can read. */
async function ensureGeneral(tx: Tx, actor: Actor) {
  const [g] = await tx.select().from(chatChannels).where(and(eq(chatChannels.organizationId, actor.organizationId), eq(chatChannels.kind, "channel"), eq(chatChannels.name, "general")));
  if (g) return g;
  const [c] = await tx.insert(chatChannels).values({ organizationId: actor.organizationId, kind: "channel", name: "general" }).returning();
  return c;
}

export async function listChannels(actor: Actor) {
  assertCan(actor, "inbox.team_chat");
  return query(actor, null, async (tx) => {
    await ensureGeneral(tx, actor);
    const rows = await tx.execute<{ id: string; kind: string; name: string; direct_key: string | null; unread: number; last_at: Date | null; last_body: string | null; member_count: number; member: boolean }>(sql`
      select c.id, c.kind, c.name, c.direct_key,
        (select count(*)::int from chat_messages m where m.channel_id = c.id and m.deleted_at is null and (m.user_id is distinct from ${actor.userId})
          and m.created_at > coalesce((select last_read_at from chat_members cm where cm.channel_id = c.id and cm.user_id = ${actor.userId}), 'epoch')) as unread,
        (select max(created_at) from chat_messages m where m.channel_id = c.id) as last_at,
        (select concat_ws(': ', u.name, coalesce(nullif(m.body, ''), m.card->>'title')) from chat_messages m left join "user" u on u.id = m.user_id
          where m.channel_id = c.id and m.deleted_at is null order by m.created_at desc limit 1) as last_body,
        (select count(*)::int from chat_members cm where cm.channel_id = c.id) as member_count,
        exists(select 1 from chat_members cm where cm.channel_id = c.id and cm.user_id = ${actor.userId}) as member
      from chat_channels c
      where c.organization_id = ${actor.organizationId} and c.archived_at is null
        and (c.kind = 'channel' or exists(select 1 from chat_members cm where cm.channel_id = c.id and cm.user_id = ${actor.userId}))
      order by (c.kind = 'channel' and c.name = 'general') desc, last_at desc nulls last, c.name`);
    // name DMs after the other person
    const dmIds = rows.filter((r) => r.kind === "direct").map((r) => r.id);
    const others = dmIds.length
      ? await tx.select({ channelId: chatMembers.channelId, name: user.name, userId: chatMembers.userId }).from(chatMembers).innerJoin(user, eq(user.id, chatMembers.userId)).where(and(inArray(chatMembers.channelId, dmIds)))
      : [];
    return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.kind === "direct" ? (others.find((o) => o.channelId === r.id && o.userId !== actor.userId)?.name ?? "Direct message") : r.name, unread: r.unread, lastAt: r.last_at ? new Date(r.last_at) : null, last: r.last_body, memberCount: r.member_count }));
  });
}

export const createChannel = defineCommand({
  name: "chat.createChannel",
  permission: "inbox.team_chat",
  input: z.object({ name: z.string().trim().toLowerCase().min(2).max(40).regex(/^[a-z0-9][a-z0-9-_ ]*$/, "Letters, numbers and dashes") }),
  run: async ({ tx, actor }, input) => {
    const name = input.name.replace(/\s+/g, "-");
    const [dupe] = await tx.select({ id: chatChannels.id }).from(chatChannels).where(and(eq(chatChannels.organizationId, actor.organizationId), eq(chatChannels.kind, "channel"), eq(chatChannels.name, name)));
    if (dupe) throw invalid("A channel with that name exists", { name: ["Already taken"] });
    const [c] = await tx.insert(chatChannels).values({ organizationId: actor.organizationId, kind: "channel", name, createdBy: actor.userId }).returning({ id: chatChannels.id });
    return c;
  },
});

export const createGroup = defineCommand({
  name: "chat.createGroup",
  permission: "inbox.team_chat",
  input: z.object({ name: z.string().trim().min(1, "Name the group").max(60), members: z.array(z.uuid()).min(1, "Add at least one person").max(100) }),
  run: async ({ tx, actor }, input) => {
    const ids = [...new Set([actor.userId!, ...input.members])];
    const ok = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), inArray(memberships.userId, ids), eq(memberships.status, "active")));
    if (ok.length !== ids.length) throw notFound("Team member");
    const [c] = await tx.insert(chatChannels).values({ organizationId: actor.organizationId, kind: "group", name: input.name, createdBy: actor.userId }).returning({ id: chatChannels.id });
    await tx.insert(chatMembers).values(ids.map((u) => ({ organizationId: actor.organizationId, channelId: c.id, userId: u })));
    return c;
  },
});

export const openDirect = defineCommand({
  name: "chat.openDirect",
  permission: "inbox.team_chat",
  input: z.object({ userId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    if (input.userId === actor.userId) throw invalid("Pick someone else");
    const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, input.userId), eq(memberships.status, "active")));
    if (!m) throw notFound("Team member");
    const key = [actor.userId!, input.userId].sort().join(":");
    const [c] = await tx.insert(chatChannels).values({ organizationId: actor.organizationId, kind: "direct", name: "dm", directKey: key, createdBy: actor.userId }).onConflictDoNothing().returning({ id: chatChannels.id });
    const id = c?.id ?? (await tx.select({ id: chatChannels.id }).from(chatChannels).where(and(eq(chatChannels.organizationId, actor.organizationId), eq(chatChannels.directKey, key))))[0].id;
    await tx.insert(chatMembers).values([actor.userId!, input.userId].map((u) => ({ organizationId: actor.organizationId, channelId: id, userId: u }))).onConflictDoNothing();
    return { id };
  },
});

async function channelFor(tx: Tx, actor: Actor, channelId: string) {
  const [c] = await tx.select().from(chatChannels).where(and(eq(chatChannels.id, channelId), eq(chatChannels.organizationId, actor.organizationId)));
  if (!c) throw notFound("Channel");
  if (c.kind !== "channel") {
    const [mem] = await tx.select().from(chatMembers).where(and(eq(chatMembers.channelId, c.id), eq(chatMembers.userId, actor.userId!)));
    if (!mem) throw forbidden();
  }
  return c;
}

export async function listChatMessages(actor: Actor, channelId: string) {
  assertCan(actor, "inbox.team_chat");
  return query(actor, null, async (tx) => {
    const channel = await channelFor(tx, actor, channelId);
    const rows = await tx
      .select({ m: chatMessages, name: user.name })
      .from(chatMessages)
      .leftJoin(user, eq(user.id, chatMessages.userId))
      .where(and(eq(chatMessages.channelId, channelId), isNull(chatMessages.deletedAt)))
      .orderBy(desc(chatMessages.createdAt))
      .limit(200);
    await tx
      .insert(chatMembers)
      .values({ organizationId: actor.organizationId, channelId, userId: actor.userId!, lastReadAt: new Date() })
      .onConflictDoUpdate({ target: [chatMembers.channelId, chatMembers.userId], set: { lastReadAt: new Date() } });
    return { channel, messages: rows.reverse() };
  });
}

export const postChat = defineCommand({
  name: "chat.post",
  permission: "inbox.team_chat",
  input: z
    .object({ channelId: z.uuid(), body: z.string().trim().max(4000), card: z.object({ kind: z.enum(CARD_KINDS), id: z.uuid() }).nullish() })
    .refine((v) => v.body || v.card, { message: "Write a message", path: ["body"] }),
  run: async ({ tx, actor }, input) => {
    const channel = await channelFor(tx, actor, input.channelId);
    const card = input.card ? await resolveCard(actor, input.card.kind, input.card.id) : null;
    if (input.card && !card) throw notFound("That record");
    const [m] = await tx.insert(chatMessages).values({ organizationId: actor.organizationId, channelId: channel.id, userId: actor.userId, body: input.body, card }).returning({ id: chatMessages.id });
    await tx
      .insert(chatMembers)
      .values({ organizationId: actor.organizationId, channelId: channel.id, userId: actor.userId!, lastReadAt: new Date() })
      .onConflictDoUpdate({ target: [chatMembers.channelId, chatMembers.userId], set: { lastReadAt: new Date() } });
    // DMs and @mentions notify; channel chatter doesn't, to keep notifications useful.
    const recipients = new Set<string>();
    if (channel.kind === "direct") for (const u of channel.directKey!.split(":")) if (u !== actor.userId) recipients.add(u);
    if (channel.kind === "group") for (const r of await tx.select({ u: chatMembers.userId }).from(chatMembers).where(eq(chatMembers.channelId, channel.id))) if (r.u !== actor.userId) recipients.add(r.u);
    // Everybody in a group or a direct chat hears about it already, and nobody outside may read along.
    if (channel.kind === "channel" && input.body.includes("@")) {
      const all = await tx.select({ userId: memberships.userId, name: user.name, permissions: roles.permissions }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).innerJoin(roles, eq(roles.id, memberships.roleId)).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active")));
      const team = all.filter((m) => hasPermission(m.permissions, "inbox.team_chat"));
      for (const u of findMentions(input.body, team).flatMap((h) => h.userIds)) if (u !== actor.userId) recipients.add(u);
    }
    const title = channel.kind === "direct" ? `Message from ${actor.userName}` : channel.kind === "group" ? `${actor.userName} in ${channel.name}` : `${actor.userName} mentioned you in #${channel.name}`;
    const text = input.body ? preview(input.body) : `Shared ${card!.title}`;
    for (const u of recipients) await notifyUser(actor.organizationId, u, { type: "chat.message", title, body: text, link: `/inbox/team?c=${channel.id}` });
    return m;
  },
});

export const deleteChat = defineCommand({
  name: "chat.delete",
  permission: "inbox.team_chat",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [m] = await tx.select().from(chatMessages).where(and(eq(chatMessages.id, input.id), eq(chatMessages.organizationId, actor.organizationId)));
    if (!m) throw notFound("Message");
    if (m.userId !== actor.userId && !can(actor, "team.manage")) throw forbidden();
    await tx.update(chatMessages).set({ deletedAt: new Date() }).where(eq(chatMessages.id, m.id));
  },
});

export async function teamChatUnread(actor: Actor) {
  if (!can(actor, "inbox.team_chat")) return 0;
  return (await listChannels(actor)).reduce((s, c) => s + c.unread, 0);
}
