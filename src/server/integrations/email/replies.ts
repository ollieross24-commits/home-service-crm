import "server-only";
import { randomInt } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { Resend } from "resend";
import { systemDb } from "@/server/db/client";
import { platformSettings } from "@/server/db/schema";
import { senderOf } from "@/lib/email-reply";
import { appUrl } from "@/lib/app-url";
import { precondition } from "@/server/domain/_core/errors";
import { clearPlatform, getPlatform, setPlatform } from "../credentials";
import { platformEmail, sendEmail } from "./index";
import { emailLayout } from "./templates";

/**
 * Email replies coming in. Squall's Resend account receives everything sent to one domain (Resend gives every account
 * one for free) and tells Squall about each. Emails to prospects carry a second reply address there with a code nobody
 * can guess, so a copy of the answer finds its way to the right record. The business's own address stays first, so the
 * answer also lands in its mailbox like before.
 */
export type ReplySettings = { domain: string; webhookId: string; at: string; /** Code of the test email that's on its way. */ check: string; /** When a test came back. Until then no email carries the address. */ checkedAt: string | null };

const KEY = "email_replies";
const DOMAIN = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const hookUrl = () => `${appUrl()}/api/webhooks/email-replies`;
const read = () => getPlatform<ReplySettings>(KEY).catch(() => null);

export const replySettings = async (): Promise<ReplySettings | null> => (await read())?.value ?? null;

/** Lower case letters and numbers only: some mail apps change the case of an address. 80 bits. */
export const newCode = () => Array.from({ length: 16 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[randomInt(32)]).join("");
const address = (kind: "reply" | "check", code: string, domain: string) => `${kind}-${code}@${domain}`;
/** The code in the first address that has one, whatever the domain: an older email can still be answered after it changed. */
export function codeIn(addresses: string[]): { kind: "reply" | "check"; code: string } | null {
  for (const a of addresses.slice(0, 200)) {
    const m = /(?:^|[<\s"])(reply|check)-([a-z0-9]{16})@/i.exec(a.slice(0, 400));
    if (m) return { kind: m[1].toLowerCase() as "reply", code: m[2].toLowerCase() };
  }
  return null;
}

/** A fresh reply address for one email, or null while replies are off or not tested yet. */
export async function newReplyAddress(): Promise<{ code: string; address: string } | null> {
  const s = await replySettings();
  if (!s?.checkedAt) return null;
  const code = newCode();
  return { code, address: address("reply", code, s.domain) };
}

const said = (m: string) => (/restricted|permission|not authorized/i.test(m) ? "This Resend key can only send emails. Connect a key with Full access first." : `Resend said: ${m}`);

/** Our own webhooks in that account, so turning it on again never leaves a second one behind. */
async function dropHooks(resend: Resend, id?: string) {
  const all = await resend.webhooks.list();
  for (const w of all.data?.data ?? []) if (w.id === id || w.endpoint === hookUrl()) await resend.webhooks.remove(w.id);
}

export async function turnOnReplies(typed: string): Promise<ReplySettings> {
  const p = await platformEmail();
  if (!p) throw precondition("Connect Resend first.");
  const domain = typed.trim().toLowerCase().replace(/^.*@/, "").replace(/[>\s]+$/, "");
  if (!DOMAIN.test(domain)) throw precondition("Paste the receiving address from Resend. It ends in .resend.app.");
  const resend = new Resend(p.apiKey);
  await dropHooks(resend, (await replySettings())?.webhookId);
  const made = await resend.webhooks.create({ endpoint: hookUrl(), events: ["email.received"] });
  if (made.error || !made.data) {
    // The old one is gone by now, so nothing may keep saying that replies are on.
    await clearPlatform(KEY);
    throw precondition(said(made.error?.message ?? "couldn't set up the connection"));
  }
  const s: ReplySettings = { domain, webhookId: made.data.id, at: new Date().toISOString(), check: newCode(), checkedAt: null };
  await setPlatform(KEY, s, made.data.signing_secret);
  return s;
}

/** Sends an email to ourselves through the whole way round. It coming back is what switches replies on. */
export async function testReplies(): Promise<{ to: string; error: string | null }> {
  const s = await replySettings();
  if (!s) throw precondition("Switch replies on first.");
  const to = address("check", s.check, s.domain);
  const text = "This is a test from Squall. When it arrives, replies from prospects are picked up.";
  const r = await sendEmail({ organizationId: null, to, subject: "Squall reply test", category: "auth.test", html: emailLayout({ businessName: "Squall", heading: "Reply test", bodyHtml: `<p>${text}</p>` }), text });
  return { to, error: r.status === "sent" ? null : (r.error ?? "It didn't go out") };
}

/** One statement, so a test that arrives while replies are being switched off can't bring them back. */
export async function testArrived(code: string): Promise<boolean> {
  const T = platformSettings;
  const rows = await systemDb().update(T).set({ value: sql`${T.value} || jsonb_build_object('checkedAt', coalesce(${T.value}->>'checkedAt', ${new Date().toISOString()}::text))` }).where(and(eq(T.key, KEY), sql`${T.value}->>'check' = ${code}`)).returning({ key: T.key });
  return rows.length > 0;
}

export async function turnOffReplies() {
  const [s, p] = [await replySettings(), await platformEmail()];
  await clearPlatform(KEY);
  if (s && p) await dropHooks(new Resend(p.apiKey), s.webhookId).catch((e) => console.error(e));
}

export type ReplyEvent = { eventId: string; emailId: string; to: string[] };

/** Checks that Resend really sent this. Null while replies are off, throws when the signature is wrong. */
export async function readReplyEvent(raw: string, h: Headers): Promise<ReplyEvent | "ignored" | null> {
  const s = await read();
  if (!s?.secret) return null;
  const eventId = h.get("svix-id") ?? "";
  const ev = new Resend("re_unused").webhooks.verify({ payload: raw, headers: { id: eventId, timestamp: h.get("svix-timestamp") ?? "", signature: h.get("svix-signature") ?? "" }, webhookSecret: s.secret });
  if (ev.type !== "email.received") return "ignored";
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  // "received_for" is who it was delivered to. The code can be in there alone, when they put Squall's address in Bcc.
  return { eventId, emailId: ev.data.email_id, to: [...list(ev.data.to), ...list(ev.data.cc), ...list(ev.data.received_for)] };
}

/** pass: that address really sent it. fail: its mail service says it didn't. unsure: many small businesses never set this up. */
export type ReplyContent = { proof: "pass" | "fail" | "unsure"; from: string; name: string | null; subject: string; text: string | null; html: string | null; headers: Record<string, unknown>; files: string[] };

/** The email itself. Resend's notice only says that there is one. */
export async function fetchReply(emailId: string): Promise<ReplyContent> {
  const p = await platformEmail();
  if (!p) throw new Error("Resend isn't connected");
  // Pictures inside the email would come along as text otherwise.
  const r = await new Resend(p.apiKey).emails.receiving.get(emailId, { html_format: "cid" });
  if (r.error || !r.data) throw new Error(r.error?.message ?? "Couldn't read the email");
  // Worked out by Resend's own mail server. The library doesn't list it yet.
  const d = r.data as typeof r.data & { authentication?: { spf?: string; dkim?: string; dmarc?: string } | null };
  const auth = d.authentication;
  const { email, name } = senderOf(d.from ?? "");
  return { proof: auth?.dmarc === "pass" || (auth?.dkim === "pass" && auth.dmarc !== "fail") ? "pass" : auth?.dmarc === "fail" ? "fail" : "unsure", from: email, name: name ?? senderOf(String(d.headers?.from ?? "")).name, subject: d.subject ?? "", text: d.text, html: d.html, headers: { "message-id": d.message_id, ...(d.headers ?? {}) }, files: (d.attachments ?? []).flatMap((a) => (a.filename && a.content_disposition !== "inline" ? [a.filename] : [])) };
}
