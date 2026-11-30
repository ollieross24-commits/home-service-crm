import "server-only";
import { eq } from "drizzle-orm";
import { Resend } from "resend";
import { systemDb } from "@/server/db/client";
import { outboundEmails } from "@/server/db/schema";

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

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    await db
      .update(outboundEmails)
      .set({ status: "not_sent", error: "Email provider not connected" })
      .where(eq(outboundEmails.id, row.id));
    return { id: row.id, status: "not_sent", error: "Email provider not connected" };
  }

  try {
    const resend = new Resend(apiKey);
    const res = await resend.emails.send({
      from: process.env.EMAIL_FROM ?? "no-reply@example.com",
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      replyTo: input.replyTo,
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
