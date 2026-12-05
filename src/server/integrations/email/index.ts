import "server-only";
import { eq } from "drizzle-orm";
import { Resend } from "resend";
import { systemDb } from "@/server/db/client";
import { organizations, outboundEmails } from "@/server/db/schema";
import { getConnection, getPlatform } from "../credentials";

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
};

export type SendEmailResult = { id: string; status: "sent" | "failed" | "not_sent"; error?: string };

export function emailProviderStatus(): { connected: boolean; provider: string | null; from: string | null } {
  const connected = Boolean(process.env.RESEND_API_KEY);
  return { connected, provider: connected ? "resend" : null, from: process.env.EMAIL_FROM ?? null };
}

export type PlatformEmail = { from: string; at: string };
export type OrgEmailDomain = { domain: string; domainId: string; local: string; status: string; records?: { type: string; name: string; value: string; priority?: number; status: string }[] };

/** Squall's Resend account: from the environment, or saved by the platform owner in the app. */
export async function platformEmail(): Promise<{ apiKey: string; from: string } | null> {
  if (process.env.RESEND_API_KEY) return { apiKey: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM ?? "no-reply@example.com" };
  const saved = await getPlatform<PlatformEmail, { apiKey: string }>("email").catch(() => null);
  return saved?.secret?.apiKey ? { apiKey: saved.secret.apiKey, from: saved.value.from } : null;
}

const bare = (from: string) => from.match(/<([^>]+)>/)?.[1] ?? from.trim();
const quoted = (name: string) => `"${name.replace(/["\\<>]/g, "")}"`;

/** Emails about people's own Squall account (sign-in, invitations, alerts to staff). Squall sends these itself. */
export const accountEmail = (category: string) => /^(auth|team|notification)\./.test(category);

/**
 * Who an email is from. Emails to customers go out only from the business's own verified domain. Account emails
 * to staff come from Squall's address under the business name, with replies going to the business.
 */
export async function emailSender(organizationId: string | null, category = "customer") {
  const platform = await platformEmail();
  if (!platform) return null;
  if (!organizationId) return { apiKey: platform.apiKey, from: platform.from, replyTo: undefined as string | undefined };
  const [org] = await systemDb().select({ name: organizations.name, email: organizations.email, settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  // Demo businesses are made-up: their emails are recorded but never sent.
  if (org?.settings.demo) return null;
  const own = await getConnection<OrgEmailDomain>(organizationId, "email_domain").catch(() => null);
  const name = org?.name ?? "Squall";
  if (own?.meta.status === "verified") return { apiKey: platform.apiKey, from: `${quoted(name)} <${own.meta.local}@${own.meta.domain}>`, replyTo: org?.email ?? undefined };
  if (accountEmail(category)) return { apiKey: platform.apiKey, from: `${quoted(name)} <${bare(platform.from)}>`, replyTo: org?.email ?? undefined };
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
    const error = input.organizationId && !accountEmail(input.category) && (await platformEmail()) ? "Connect your email domain in Settings → Integrations" : "Email provider not connected";
    await db.update(outboundEmails).set({ status: "not_sent", error }).where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "not_sent", error };
  }

  try {
    const resend = new Resend(sender.apiKey);
    const res = await resend.emails.send({
      from: sender.from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      replyTo: input.replyTo ?? sender.replyTo,
    });
    if (res.error) throw new Error(res.error.message);
    await db
      .update(outboundEmails)
      .set({ status: "sent", provider: "resend", providerMessageId: res.data?.id ?? null, sentAt: new Date() })
      .where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "sent" };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.update(outboundEmails).set({ status: "failed", provider: "resend", error }).where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "failed", error };
  }
}
