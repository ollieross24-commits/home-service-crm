import "server-only";
import { eq, sql } from "drizzle-orm";
import nodemailer from "nodemailer";
import { Resend } from "resend";
import { systemDb } from "@/server/db/client";
import { organizations, outboundEmails } from "@/server/db/schema";
import { getConnection, getPlatform } from "../credentials";
import { whyNot } from "@/lib/email-problems";
import { gmailConnection, sendViaGmail } from "./gmail-oauth";
import { EMAIL_TAG } from "./tag";
import { checkMailDomains } from "./domains";
import { badAddress } from "./problems";

export type SendEmailInput = {
  organizationId: string | null;
  to: string;
  subject: string;
  html: string;
  text?: string;
  category: string;
  entityType?: string;
  entityId?: string;
  replyTo?: string;
  /** A second address replies go to, next to the business's own, so Squall gets a copy. */
  alsoReplyTo?: string;
  /** Extra headers, such as List-Unsubscribe. */
  headers?: Record<string, string>;
  /** Files sent with the email (a signed agreement as a PDF). Not kept in the email log. */
  attachments?: { filename: string; content: Buffer; contentType: string }[];
};

export type SendEmailResult = { id: string; status: "sent" | "failed" | "not_sent"; error?: string };

export function emailProviderStatus(): { connected: boolean; provider: string | null; from: string | null } {
  if (process.env.RESEND_API_KEY) return { connected: true, provider: "resend", from: process.env.EMAIL_FROM ?? null };
  const gmail = gmailAccount();
  return { connected: Boolean(gmail), provider: gmail ? "gmail" : null, from: gmail ? `Squall <${gmail.user}>` : null };
}

export type PlatformEmail = { from: string; at: string };
export type OrgEmailDomain = { domain: string; domainId: string; local: string; status: string; records?: { type: string; name: string; value: string; priority?: number; status: string }[] };

/** Squall's Resend account: from the environment, or saved by the platform owner in the app. */
export async function platformEmail(): Promise<{ apiKey: string; from: string } | null> {
  if (process.env.RESEND_API_KEY) return { apiKey: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM ?? "no-reply@example.com" };
  const saved = await getPlatform<PlatformEmail, { apiKey: string }>("email").catch(() => null);
  return saved?.secret?.apiKey ? { apiKey: saved.secret.apiKey, from: saved.value.from } : null;
}

/**
 * Free fallback for Squall's own account emails: a Gmail account sending through Gmail's SMTP server with an app
 * password (GMAIL_USER + GMAIL_APP_PASSWORD). Used only when Resend isn't set up, and never for customer emails.
 */
export function gmailAccount(): { user: string; pass: string } | null {
  const raw = process.env.GMAIL_USER?.trim().toLowerCase();
  // "squall.crm" and "squall.crm@gmail.com" both mean the same account.
  const user = raw && !raw.includes("@") ? `${raw}@gmail.com` : raw;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  return user && pass ? { user, pass } : null;
}

type Transport =
  | { kind: "resend"; apiKey: string }
  | { kind: "gmail"; user: string; pass: string }
  /** The business's own Gmail, connected with "Connect Gmail". */
  | { kind: "gmail_api"; organizationId: string; email: string; refreshToken: string };

const bare = (from: string) => from.match(/<([^>]+)>/)?.[1] ?? from.trim();
const quoted = (name: string) => `"${name.replace(/["\\<>]/g, "")}"`;

/** Emails about people's own Squall account (sign-in, invitations, alerts to staff). Squall sends these itself. */
export const accountEmail = (category: string) => /^(auth|team|notification)\./.test(category);

/**
 * Who an email is from. Emails to customers go out only from the business's own verified domain. Account emails
 * to staff come from Squall's address under the business name, with replies going to the business.
 */
export async function emailSender(organizationId: string | null, category = "customer"): Promise<{ transport: Transport; from: string; replyTo: string | undefined } | null> {
  const platform = await platformEmail();
  const gmail = platform ? null : gmailAccount();
  // Squall's own sender: Resend when set up, otherwise the Gmail account (Gmail only sends as its own address).
  const own: { transport: Transport; address: string; from: string } | null = platform
    ? { transport: { kind: "resend", apiKey: platform.apiKey }, address: bare(platform.from), from: platform.from }
    : gmail
      ? { transport: { kind: "gmail", ...gmail }, address: gmail.user, from: `Squall <${gmail.user}>` }
      : null;
  if (!organizationId) return own ? { transport: own.transport, from: own.from, replyTo: undefined } : null;
  const [org] = await systemDb().select({ name: organizations.name, email: organizations.email, settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  // Demo businesses are made-up: their emails are recorded but never sent.
  if (org?.settings.demo) return null;
  const name = org?.name ?? "Squall";
  if (platform) {
    const domain = await getConnection<OrgEmailDomain>(organizationId, "email_domain").catch(() => null);
    if (domain?.meta.status === "verified") return { transport: own!.transport, from: `${quoted(name)} <${domain.meta.local}@${domain.meta.domain}>`, replyTo: org?.email ?? undefined };
  }
  // The business's own Gmail sends everything for it, from its own address.
  const g = await gmailConnection(organizationId);
  if (g?.meta.status === "connected" && g.secret?.refreshToken) {
    return { transport: { kind: "gmail_api", organizationId, email: g.meta.email, refreshToken: g.secret.refreshToken }, from: `${quoted(name)} <${g.meta.email}>`, replyTo: undefined };
  }
  if (own && accountEmail(category)) return { transport: own.transport, from: `${quoted(name)} <${own.address}>`, replyTo: org?.email ?? undefined };
  return null;
}

/** For screens: whether this business's emails go out (customer emails by default), and from what address. */
export async function emailStatus(organizationId: string | null, category = "customer") {
  const s = await emailSender(organizationId, category);
  return { connected: Boolean(s), from: s?.from ?? null };
}

/**
 * Records the email, then sends it through the configured provider.
 * If no provider is configured, the email is stored with status `not_sent` — it is never reported as sent.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const db = systemDb();
  const [row] = await db
    .insert(outboundEmails)
    .values({
      organizationId: input.organizationId,
      toAddress: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      category: input.category,
      entityType: input.entityType,
      entityId: input.entityId,
      status: "queued",
    })
    .returning({ id: outboundEmails.id });

  const sender = await emailSender(input.organizationId, input.category);
  if (!sender) {
    const error = input.organizationId && !accountEmail(input.category) && ((await platformEmail()) || gmailAccount()) ? "Connect your Gmail or your email domain in Settings → Integrations" : "Email provider not connected";
    await db.update(outboundEmails).set({ status: "not_sent", error }).where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "not_sent", error };
  }

  // Emails about somebody's own Squall account always go: a sign-in link has no other way to reach them.
  const about = input.organizationId && !accountEmail(input.category) ? input.organizationId : null;
  if (about) await checkMailDomains([input.to]).catch((e) => console.error(e));
  const bad = about ? await badAddress(db, about, input.to) : null;
  if (bad) {
    const error = `${whyNot(bad.kind)}, so it wasn't sent. ${bad.kind === "spam" ? "Call or text them instead." : "Check the address with them."}`;
    await db.update(outboundEmails).set({ status: "failed", error }).where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "failed", error };
  }

  const provider = sender.transport.kind;
  try {
    // The business's own address stays first: a mail app that only uses one still reaches them.
    const main = input.replyTo ?? sender.replyTo;
    const replyTo = input.alsoReplyTo ? [main ?? bare(sender.from), input.alsoReplyTo] : main ? [main] : undefined;
    let providerMessageId: string | null = null;
    if (sender.transport.kind === "resend") {
      const res = await new Resend(sender.transport.apiKey).emails.send({ from: sender.from, to: input.to, subject: input.subject, html: input.html, text: input.text, replyTo, headers: input.headers, tags: [{ name: EMAIL_TAG, value: row.id }], attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.content })) });
      if (res.error) throw new Error(res.error.message);
      providerMessageId = res.data?.id ?? null;
    } else if (sender.transport.kind === "gmail_api") {
      providerMessageId = await sendViaGmail(sender.transport.organizationId, sender.transport.refreshToken, sender.transport.email, { from: sender.from, to: input.to, subject: input.subject, html: input.html, text: input.text, replyTo: replyTo?.join(", "), headers: input.headers, attachments: input.attachments });
    } else {
      const mail = nodemailer.createTransport({ service: "gmail", auth: { user: sender.transport.user, pass: sender.transport.pass } });
      const info = await mail.sendMail({ from: sender.from, to: input.to, subject: input.subject, html: input.html, text: input.text, replyTo: replyTo?.join(", "), headers: input.headers, attachments: input.attachments });
      providerMessageId = info.messageId ?? null;
    }
    await db
      .update(outboundEmails)
      // Resend can say that it came back before this line is reached.
      .set({ status: sql`case when ${outboundEmails.status} = 'queued' then 'sent'::email_status else ${outboundEmails.status} end`, provider, providerMessageId, sentAt: new Date() })
      .where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "sent" };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.update(outboundEmails).set({ status: "failed", provider, error }).where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "failed", error };
  }
}
