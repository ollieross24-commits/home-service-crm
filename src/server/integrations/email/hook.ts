import "server-only";
import { Resend } from "resend";
import { appUrl } from "@/lib/app-url";
import { problemFrom, type EmailProblem } from "@/lib/email-problems";
import { precondition } from "@/server/domain/_core/errors";
import { clearPlatform, getPlatform, setPlatform } from "../credentials";
import { platformEmail } from "./index";
import { EMAIL_TAG } from "./tag";

/**
 * The one connection through which Resend tells Squall things: that an email came back or was marked as spam, and that
 * an email came in. It's one for both, because Resend's free plan has a single webhook.
 */
export type HookSettings = { id: string; replies: boolean; at: string };
const KEY = "email_hook";
const hookUrl = () => `${appUrl()}/api/webhooks/email-replies`;
const read = () => getPlatform<HookSettings>(KEY).catch(() => null);

export const hookSettings = async (): Promise<HookSettings | null> => (await read())?.value ?? null;

const said = (m: string) => (/restricted|permission|not authorized/i.test(m) ? "This Resend key can only send emails. Connect a key with Full access first." : `Resend said: ${m}`);

/** Our own webhooks in that account, so turning it on again never leaves a second one behind. */
async function dropHooks(resend: Resend, id?: string) {
  const all = await resend.webhooks.list();
  for (const w of all.data?.data ?? []) if (w.id === id || w.endpoint === hookUrl()) await resend.webhooks.remove(w.id);
}

export async function connectHook(replies: boolean): Promise<HookSettings> {
  const p = await platformEmail();
  if (!p) throw precondition("Connect Resend first.");
  const resend = new Resend(p.apiKey);
  await dropHooks(resend, (await hookSettings())?.id);
  const made = await resend.webhooks.create({ endpoint: hookUrl(), events: ["email.bounced", "email.complained", "email.suppressed", ...(replies ? (["email.received"] as const) : [])] });
  if (made.error || !made.data) {
    // The old one is gone by now, so nothing may keep saying that it's on.
    await clearPlatform(KEY);
    throw precondition(said(made.error?.message ?? "couldn't set up the connection"));
  }
  const s: HookSettings = { id: made.data.id, replies, at: new Date().toISOString() };
  await setPlatform(KEY, s, made.data.signing_secret);
  return s;
}

export async function dropHook() {
  const [s, p] = [await hookSettings(), await platformEmail()];
  await clearPlatform(KEY);
  if (s && p) await dropHooks(new Resend(p.apiKey), s.id).catch((e) => console.error(e));
}

export type ReplyEvent = { eventId: string; emailId: string; to: string[] };
export type ProblemEvent = EmailProblem & { eventId: string; /** Resend's own number for the email. */ emailId: string; /** Ours, sent along with it. */ ours: string | null; to: string[] };
export type HookEvent = { reply: ReplyEvent } | { problem: ProblemEvent } | "ignored";

/** Checks that Resend really sent this. Null while nothing is connected, throws when the signature is wrong. */
export async function readHookEvent(raw: string, h: Headers): Promise<HookEvent | null> {
  const s = await read();
  if (!s?.secret) return null;
  const eventId = h.get("svix-id") ?? "";
  const ev = new Resend("re_unused").webhooks.verify({ payload: raw, headers: { id: eventId, timestamp: h.get("svix-timestamp") ?? "", signature: h.get("svix-signature") ?? "" }, webhookSecret: s.secret });
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  if (ev.type === "email.received") {
    if (!s.value.replies) return "ignored";
    // "received_for" is who it was delivered to. The code can be in there alone, when they put Squall's address in Bcc.
    return { reply: { eventId, emailId: ev.data.email_id, to: [...list(ev.data.to), ...list(ev.data.cc), ...list(ev.data.received_for)] } };
  }
  const problem = problemFrom(ev as unknown as { type: string; data?: Record<string, unknown> });
  if (!problem) return "ignored";
  const d = ev.data as { email_id?: unknown; to?: unknown; tags?: Record<string, unknown> };
  const ours = d.tags?.[EMAIL_TAG];
  return { problem: { ...problem, eventId, emailId: String(d.email_id ?? ""), ours: typeof ours === "string" ? ours : null, to: list(d.to) } };
}
