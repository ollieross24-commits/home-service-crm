import "server-only";
import MailComposer from "nodemailer/lib/mail-composer";
import { appUrl } from "@/lib/app-url";
import { getConnection, removeConnection, saveConnection } from "../credentials";

/**
 * "Connect Gmail": a business signs in with Google once, and Squall sends its emails through the Gmail API from
 * that address. Only the gmail.send scope is asked for, so Squall can send but never read the mailbox.
 * Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from a Google Cloud OAuth client.
 */

export const GMAIL_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send"];

export type GmailMeta = { email: string; status: "connected" | "reconnect"; error?: string };
type GmailSecret = { refreshToken: string };

/** The OAuth client, ignoring spaces, line breaks or quotes picked up when the values were pasted in. */
const clean = (v: string | undefined) => v?.trim().replace(/^["']|["']$/g, "").trim() ?? "";
const clientId = () => clean(process.env.GOOGLE_CLIENT_ID);
const clientSecret = () => clean(process.env.GOOGLE_CLIENT_SECRET);

export function gmailOAuthConfigured() {
  return Boolean(clientId() && clientSecret());
}

export const gmailRedirectUri = () => `${appUrl()}/api/integrations/gmail/callback`;

export function gmailAuthUrl(state: string, loginHint?: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", clientId());
  u.searchParams.set("redirect_uri", gmailRedirectUri());
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", GMAIL_SCOPES.join(" "));
  // offline + consent so Google always hands back a refresh token
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  u.searchParams.set("include_granted_scopes", "true");
  u.searchParams.set("state", state);
  if (loginHint) u.searchParams.set("login_hint", loginHint);
  return u.toString();
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...body }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw Object.assign(new Error(json.error_description || json.error || `Google said ${res.status}`), { code: json.error });
  return json;
}

/** Finishes the sign-in: swaps the code for tokens and saves the connection for the business. */
export async function finishGmailConnect(organizationId: string, userId: string, code: string) {
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: gmailRedirectUri() });
  if (!t.scope?.split(" ").includes("https://www.googleapis.com/auth/gmail.send")) throw new Error("Squall needs permission to send email. Tick the box for sending email when Google asks.");
  if (!t.refresh_token) throw new Error("Google didn't give Squall lasting access. Try connecting again.");
  // The ID token comes straight from Google over TLS in this same request, so its claims can be read as is.
  const claims = JSON.parse(Buffer.from((t.id_token ?? "..").split(".")[1] ?? "", "base64url").toString() || "{}") as { email?: string; email_verified?: boolean };
  if (!claims.email) throw new Error("Google didn't share the email address. Try connecting again.");
  await saveConnection(organizationId, "gmail", { email: claims.email.toLowerCase(), status: "connected" } satisfies GmailMeta, { refreshToken: t.refresh_token } satisfies GmailSecret, userId);
  return claims.email.toLowerCase();
}

export async function gmailConnection(organizationId: string) {
  return getConnection<GmailMeta, GmailSecret>(organizationId, "gmail").catch(() => null);
}

/** Disconnects, and tells Google to drop Squall's access too. */
export async function disconnectGmail(organizationId: string) {
  const c = await gmailConnection(organizationId);
  if (c?.secret?.refreshToken) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(c.secret.refreshToken)}`, { method: "POST" }).catch(() => null);
  await removeConnection(organizationId, "gmail");
}

export type GmailAttachment = { filename: string; content: Buffer; contentType: string };
export type GmailMessage = { from: string; to: string; subject: string; html: string; text?: string; replyTo?: string; headers?: Record<string, string>; attachments?: GmailAttachment[] };

/** Sends one email through the business's Gmail. Marks the connection for reconnecting if Google refuses the token. */
export async function sendViaGmail(organizationId: string, refreshToken: string, email: string, m: GmailMessage) {
  let access: string;
  try {
    access = (await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" })).access_token!;
  } catch (e) {
    if ((e as { code?: string }).code === "invalid_grant") {
      await saveConnection(organizationId, "gmail", { email, status: "reconnect", error: "Google access was removed or expired" } satisfies GmailMeta, undefined, null);
      throw new Error("Gmail is disconnected. Reconnect it in Settings → Integrations.");
    }
    throw e;
  }
  const raw = await new MailComposer({ from: m.from, to: m.to, subject: m.subject, html: m.html, text: m.text, replyTo: m.replyTo, headers: m.headers, attachments: m.attachments }).compile().build();
  // Google wants bigger ones, with files on them, through its upload address and as they are.
  const res =
    raw.byteLength > 1024 * 1024
      ? await fetch("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media", { method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "message/rfc822" }, body: raw as unknown as BodyInit })
      : await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "application/json" }, body: JSON.stringify({ raw: raw.toString("base64url") }) });
  const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `Gmail said ${res.status}`);
  return json.id ?? null;
}
