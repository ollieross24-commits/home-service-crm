import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { conversations, leadSources, messages, organizations } from "@/server/db/schema";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { rateLimit } from "@/server/security/rate-limit";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { inkOn } from "@/lib/referral-cards";
import { MAX_CHAT_LENGTH, resolveWebChat, VISITOR_HERE_MS, type ChatLine, type WebChatSettings } from "@/lib/web-chat";
import { defineCommand, query } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition, type Result } from "../_core/errors";
import { preview, sendSms } from "../inbox";
import { createLead } from "../leads";
import { findDuplicatesTx } from "../customers";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { isOpenNow, loadSchedulingRules } from "../scheduling";
import { isLiveAgency, recordActivity, visitorCtx } from "../outbound/gate";
import { intakeProspect, plainName } from "../outbound/intake";
import { answered, theyWrote } from "../outbound/waiting";

/**
 * The chat on a business's own website. A visitor leaves their name, a way to reach them and a message; it lands in the
 * inbox, and whatever the team writes back shows up in the visitor's window.
 *
 * Nobody proves who they are here, so a visitor is only ever shown their own chat. Which chat that is comes from a
 * secret kept in their browser; only its hash is stored.
 */

const C = conversations;
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

// ---------- Settings ----------

export async function getWebChat(actor: Actor) {
  return query(actor, ["settings.view", "settings.manage"], async (tx) => {
    const [o] = await tx.select({ settings: organizations.settings, slug: organizations.slug }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return { slug: o.slug, ...resolveWebChat(o.settings.webChat) };
  });
}

export const saveWebChat = defineCommand({
  name: "webChat.save",
  permission: "settings.manage",
  input: z.object({
    enabled: z.boolean(),
    title: z.string().trim().min(1, "Give the chat a title").max(40, "Keep it under 40 characters"),
    greeting: z.string().trim().min(1, "Write the first message").max(300),
    away: z.string().trim().min(1, "Write what people see when you're closed").max(300),
    color: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour"),
    side: z.enum(["right", "left"]),
  }),
  run: async ({ tx, actor }, input) => {
    const webChat: WebChatSettings = input;
    await tx
      .update(organizations)
      .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ webChat })}::jsonb` })
      .where(eq(organizations.id, actor.organizationId));
  },
});

// ---------- What a visitor can do ----------

type Org = typeof organizations.$inferSelect;
const live = (o: Org | undefined): o is Org => !!o && !o.deletedAt && !o.suspendedAt && resolveWebChat(o.settings.webChat).enabled;

async function chatOrg(slug: unknown) {
  if (typeof slug !== "string" || !slug || slug.length > 100) return null;
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.slug, slug));
  return live(o) ? o : null;
}

/** Everything the bubble and the window need, or null when the chat is off. */
export async function publicChat(slug: unknown, now = new Date()) {
  const o = await chatOrg(slug);
  if (!o) return null;
  const s = resolveWebChat(o.settings.webChat);
  const open = isOpenNow(await withSystemTenant({ organizationId: o.id, userId: null }, (tx) => loadSchedulingRules(tx, o.id, now, now)), now);
  return { slug: o.slug, name: o.name, title: s.title, hello: open ? s.greeting : s.away, color: s.color, ink: inkOn(s.color), side: s.side };
}

const words = z.string().trim().min(1, "Write a message").max(MAX_CHAT_LENGTH, `Keep it under ${MAX_CHAT_LENGTH.toLocaleString("en-CA")} characters`);
const startInput = z.object({
  name: z.string().max(200).transform((s) => plainName(s)).pipe(z.string().min(1, "Enter your name")),
  contact: z.string().trim().min(1, "Enter a phone number or email").max(200),
  textOk: z.boolean().default(false),
  body: words,
  page: z.string().max(2000).nullish(),
});

/** "902 555 0142" or "sam@x.com": one box, because one way to answer is enough. */
export function readContact(raw: string): { email: string | null; phone: string | null } | null {
  const s = raw.trim();
  if (s.includes("@")) return z.email().safeParse(s).success ? { email: s.toLowerCase(), phone: null } : null;
  const phone = /^[+\d\s().-]+$/.test(s) ? normalizePhone(s) : null;
  return phone && phone.length === 10 ? { email: null, phone } : null;
}

/** Only the address, never what comes after "?": that can hold private links or codes. */
const pageOf = (raw: string | null | undefined) => {
  try {
    const u = new URL(raw ?? "");
    return /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}`.slice(0, 300) : null;
  } catch {
    return null;
  }
};

const BUSY = "That's a lot of messages. Wait a few minutes, or call us.";

export async function startChat(slug: unknown, raw: unknown, ip: string | null): Promise<{ key: string }> {
  const org = await chatOrg(slug);
  if (!org) throw notFound("Chat");
  const parsed = startInput.safeParse(raw);
  if (!parsed.success) throw invalid("Please check your details.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const v = parsed.data;
  const who = readContact(v.contact);
  if (!who) throw invalid("Please check your details.", { contact: ["Enter a 10-digit phone number or an email"] });
  const ok = (await rateLimit(`chat:new:${ip ?? "none"}`, 5, 3600)) && (await rateLimit(`chat:to:${org.id}:${who.phone ?? who.email}`, 5, 86400)) && (await rateLimit(`chat:all:${org.id}`, 60, 3600));
  if (!ok) throw precondition(BUSY);

  const page = pageOf(v.page);
  const key = randomBytes(32).toString("base64url");
  const base = {
    organizationId: org.id, channel: "web", contactPhone: `web:${crypto.randomUUID()}`, contactName: v.name,
    visitorKey: hash(key), visitorEmail: who.email, visitorPhone: who.phone, visitorTextOk: v.textOk && !!who.phone, visitorPage: page, visitorSeenAt: new Date(),
    lastMessageAt: new Date(), lastMessagePreview: preview(v.body), unreadCount: 1,
  };
  const link = { customerId: null as string | null, leadId: null as string | null };
  const agency = isLiveAgency(org);
  if (!agency) {
    const known = await withSystemTenant({ organizationId: org.id, userId: null }, (tx) => findDuplicatesTx(tx, org.id, { email: who.email, phone: who.phone, includeLeads: true }));
    const customer = known.find((d) => d.kind === "customer");
    const lead = known.find((d) => d.kind === "lead");
    if (customer) link.customerId = customer.id;
    else if (lead) link.leadId = lead.id;
    else {
      const [first, ...rest] = v.name.split(" ");
      const [src] = await systemDb().select({ id: leadSources.id }).from(leadSources).where(and(eq(leadSources.organizationId, org.id), eq(leadSources.key, "website")));
      link.leadId = (
        await createLead.orThrow(systemActor(org), { firstName: first, lastName: rest.join(" ") || null, email: who.email, phone: who.phone, message: ["Website chat", v.body].join("\n"), sourceId: src?.id ?? null, utmSource: "website-chat", allowDuplicate: true } as never)
      ).id;
    }
  }
  const conv = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const ctx = visitorCtx(tx, org.id);
    const p = agency
      ? (await intakeProspect(ctx, { name: v.name, email: who.email, phone: who.phone, source: "Website chat", consentNote: "Wrote in the website chat" })).prospect
      : null;
    if (p) await theyWrote(tx, org.id, p.id);
    const [c] = await tx.insert(C).values({ ...base, ...link, prospectId: p?.id ?? null }).returning({ id: C.id, prospectId: C.prospectId });
    await tx.insert(messages).values({ organizationId: org.id, conversationId: c.id, direction: "inbound", body: v.body, status: "received", provider: "web", category: "web_chat" });
    if (p) await recordActivity(tx, { organizationId: org.id, userId: null }, p.id, { kind: "form", title: "Wrote in the website chat", detail: v.body, link: `/inbox/${c.id}` });
    await ctx.emit({ type: "chat.received", entityType: "conversation", entityId: c.id, payload: { first: true } });
    return c;
  });
  scheduleEventProcessing();
  await notifyMembersWithPermission(org.id, "inbox.send", { type: "chat.received", title: `${v.name} is writing on your website`, body: preview(v.body), link: `/inbox/${conv.id}` }, { aboutProspect: conv.prospectId });
  return { key };
}

/** The chat this browser holds the secret for, while the business still has its chat switched on. */
async function mine(key: unknown) {
  if (typeof key !== "string" || !/^[\w-]{43}$/.test(key)) return null;
  const [r] = await systemDb().select({ c: C, org: organizations }).from(C).innerJoin(organizations, eq(organizations.id, C.organizationId)).where(eq(C.visitorKey, hash(key)));
  return r && live(r.org) ? r : null;
}

export async function visitorWrites(key: unknown, raw: unknown): Promise<ChatLine> {
  const r = await mine(key);
  if (!r) throw notFound("Chat");
  const parsed = words.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error.issues[0].message);
  const body = parsed.data;
  if (!((await rateLimit(`chat:say:${r.c.id}`, 15, 60)) && (await rateLimit(`chat:day:${r.c.id}`, 200, 86400)))) throw precondition(BUSY);
  const org = r.org.id;
  const out = await withSystemTenant({ organizationId: org, userId: null }, async (tx) => {
    if (r.c.prospectId) await theyWrote(tx, org, r.c.prospectId);
    const [c] = await tx.select({ unread: C.unreadCount }).from(C).where(and(eq(C.id, r.c.id), eq(C.organizationId, org))).for("update");
    if (!c) throw notFound("Chat");
    const [m] = await tx.insert(messages).values({ organizationId: org, conversationId: r.c.id, direction: "inbound", body, status: "received", provider: "web", category: "web_chat" }).returning();
    await tx.update(C).set({ lastMessageAt: new Date(), lastMessagePreview: preview(body), unreadCount: c.unread + 1, status: "open", visitorSeenAt: new Date() }).where(eq(C.id, r.c.id));
    await visitorCtx(tx, org).emit({ type: "chat.received", entityType: "conversation", entityId: r.c.id, payload: {} });
    return { m, first: c.unread === 0 };
  });
  scheduleEventProcessing();
  // Several lines in a row are one alert.
  if (out.first) {
    const n = { type: "chat.received", title: `${r.c.contactName ?? "Someone"} wrote in the website chat`, body: preview(body), link: `/inbox/${r.c.id}` };
    if (r.c.assignedTo) await notifyUser(org, r.c.assignedTo, n);
    else await notifyMembersWithPermission(org, "inbox.send", n, { aboutProspect: r.c.prospectId });
  }
  return { id: out.m.id, mine: true, body: out.m.body, at: out.m.createdAt.toISOString() };
}

/** The visitor's own chat. `here` is true while the window is open in front of them. */
export async function visitorReads(key: unknown, here: boolean): Promise<ChatLine[] | null> {
  const r = await mine(key);
  if (!r) return null;
  if (here && (!r.c.visitorSeenAt || Date.now() - r.c.visitorSeenAt.getTime() > VISITOR_HERE_MS / 3)) {
    await systemDb().update(C).set({ visitorSeenAt: new Date() }).where(eq(C.id, r.c.id));
  }
  const rows = await systemDb()
    .select({ id: messages.id, direction: messages.direction, body: messages.body, at: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.conversationId, r.c.id), eq(messages.organizationId, r.org.id), gt(messages.createdAt, new Date(Date.now() - 90 * 86400_000))))
    .orderBy(asc(messages.createdAt))
    .limit(500);
  return rows.map((m) => ({ id: m.id, mine: m.direction === "inbound", body: m.body, at: m.at.toISOString() }));
}

// ---------- What the team can do ----------

export async function isWebChat(actor: Actor, conversationId: string) {
  if (!z.uuid().safeParse(conversationId).success) return false;
  return query(actor, "inbox.send", async (tx) => (await tx.select({ id: C.id }).from(C).where(and(eq(C.id, conversationId), eq(C.organizationId, actor.organizationId), eq(C.channel, "web")))).length > 0);
}

const recordReply = defineCommand({
  name: "webChat.reply",
  permission: "inbox.send",
  input: z.object({ conversationId: z.uuid(), body: words }),
  run: async ({ tx, actor, emit }, input) => {
    const [c] = await tx.select().from(C).where(and(eq(C.id, input.conversationId), eq(C.organizationId, actor.organizationId), eq(C.channel, "web")));
    if (!c) throw notFound("Conversation");
    if (c.prospectId) await answered(tx, actor.organizationId, { prospectId: c.prospectId });
    const [m] = await tx
      .insert(messages)
      .values({ organizationId: actor.organizationId, conversationId: c.id, direction: "outbound", body: input.body, status: "sent", provider: "web", sentBy: actor.userId, category: "web_chat" })
      .returning({ id: messages.id });
    await tx.update(C).set({ lastMessageAt: new Date(), lastMessagePreview: preview(input.body), unreadCount: 0, status: "open" }).where(eq(C.id, c.id));
    await emit({ type: "chat.replied", entityType: "conversation", entityId: c.id });
    return { messageId: m.id, phone: c.visitorTextOk ? c.visitorPhone : null };
  },
});

export type ChatReply = { conversationId: string; text: null | { ok: boolean; note: string } };

/** Answers in the chat. With `alsoText`, the same words go to their phone too, if they asked for that when they started. */
export async function replyToChat(actor: Actor, input: { conversationId: string; body: string; alsoText?: boolean }): Promise<Result<ChatReply>> {
  const r = await recordReply(actor, { conversationId: input.conversationId, body: input.body });
  if (!r.ok) return r;
  const base = { conversationId: input.conversationId, text: null };
  if (!input.alsoText || !r.data.phone) return { ok: true, data: base };
  const s = await sendSms(actor, { phone: r.data.phone, body: `${actor.organizationName}: ${input.body}`, category: "web_chat" });
  const sent = s.ok && (s.data.status === "sent" || s.data.status === "queued");
  const why = s.ok ? s.data.error : s.error.message;
  return { ok: true, data: { ...base, text: { ok: sent, note: sent ? `Also texted to ${formatPhone(r.data.phone)}` : `It's in the chat, but the text didn't go: ${why ?? "try again"}` } } };
}
