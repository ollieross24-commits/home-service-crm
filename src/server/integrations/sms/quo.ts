import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SmsEvent, SmsProvider } from "./types";

const API = "https://api.openphone.com/v1";
const MAX_SKEW_MS = 10 * 60 * 1000;

/**
 * Quo (formerly OpenPhone) public API.
 * Send: POST /v1/messages with the API key in the Authorization header.
 * Webhooks: header `openphone-signature: hmac;1;<timestamp>;<base64 signature>`, where the signature is
 * HMAC-SHA256 of `<timestamp>.<raw body>` keyed with the base64-decoded signing secret.
 */
export function verifyQuoSignature(raw: string, header: string | null, secretB64: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = header.split(";");
  if (parts.length !== 4 || parts[0] !== "hmac" || parts[1] !== "1") return false;
  const [, , ts, sig] = parts;
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > MAX_SKEW_MS) return false;
  const expected = createHmac("sha256", Buffer.from(secretB64, "base64")).update(`${ts}.${raw}`).digest();
  const given = Buffer.from(sig, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signQuoPayloadForTests(raw: string, secretB64: string, ts = Date.now()) {
  const sig = createHmac("sha256", Buffer.from(secretB64, "base64")).update(`${ts}.${raw}`).digest("base64");
  return `hmac;1;${ts};${sig}`;
}

type QuoMessage = { id: string; from: string; to: string | string[]; body?: string; text?: string; media?: { url: string; type?: string }[]; status?: string; createdAt?: string; direction?: string };

/** Call statuses Quo uses for a call nobody on the team talked on. */
const MISSED_STATUSES = new Set(["missed", "no-answer", "no_answer", "noanswer", "voicemail", "abandoned", "busy"]);

type QuoCall = {
  id?: string;
  callId?: string;
  direction?: string;
  status?: string;
  from?: string;
  to?: string | string[];
  participants?: string[];
  createdAt?: string;
  answeredAt?: string | null;
  /** Newer payloads: who was on the call, split into outside callers and the team. */
  context?: { external?: unknown[]; workspace?: unknown[] } | null;
  resolution?: string | null;
  aiHandled?: string | boolean | null;
  voicemail?: { transcript?: string | null; url?: string } | string | null;
  /** Transcript: a list of spoken lines, or one block of text. */
  dialogue?: { content?: string; text?: string }[] | null;
  transcript?: string | { text?: string } | null;
  /** Summary: a list of bullet strings, or one block of text. */
  summary?: string | string[] | null;
  nextSteps?: string[] | null;
};

const joinText = (v: unknown): string | null => {
  if (typeof v === "string") return v.trim() || null;
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : (x as { content?: string; text?: string })?.content ?? (x as { text?: string })?.text ?? "")).filter(Boolean).join(" ").trim() || null;
  if (v && typeof v === "object") return joinText((v as { text?: string }).text);
  return null;
};

/**
 * Call events. Quo's call payloads aren't as well documented as its messages, so this reads them defensively:
 * anything it can't make sense of is ignored instead of throwing, and a bad guess here can never send a text.
 */
function parseQuoCallEvent(payload: { id: string; type: string; data?: { object?: unknown } }): SmsEvent | null {
  const t = payload.type;
  const o = (payload.data?.object ?? null) as QuoCall | null;
  if (!o || !t.startsWith("call.")) return null;
  const callId = o.callId ?? o.id;
  if (!callId) return { kind: "ignored", eventId: payload.id, type: t };
  if (t === "call.transcript.completed" || t === "call.summary.completed") {
    const transcript = t === "call.transcript.completed" ? joinText(o.dialogue) ?? joinText(o.transcript) : null;
    const summary = t === "call.summary.completed" ? joinText(o.summary) : null;
    if (!transcript && !summary) return { kind: "ignored", eventId: payload.id, type: t };
    return { kind: "call_text", eventId: payload.id, callId, transcript, summary };
  }
  if (t !== "call.completed" && t !== "call.missed" && t !== "call.voicemail.completed" && t !== "call.ringing") return { kind: "ignored", eventId: payload.id, type: t };
  if (t === "call.ringing") return { kind: "ignored", eventId: payload.id, type: t };
  const direction = o.direction === "outgoing" || o.direction === "outbound" ? "outgoing" : "incoming";
  const num = (v: unknown): string | undefined => (typeof v === "string" ? v : v && typeof v === "object" ? ((v as { phoneNumber?: string; number?: string }).phoneNumber ?? (v as { number?: string }).number) : undefined);
  const to = Array.isArray(o.to) ? o.to[0] : o.to;
  // Older payloads have from/to; newer ones list the outside caller and the team's number under context.
  const incoming = direction === "incoming";
  const ext = num(o.context?.external?.[0]);
  const ws = num(o.context?.workspace?.[0]);
  const from = o.from ?? o.participants?.[0] ?? (incoming ? ext : ws);
  const toNum = to ?? o.participants?.[1] ?? (incoming ? ws : ext);
  if (!from || !toNum) return { kind: "ignored", eventId: payload.id, type: t };
  const vm = typeof o.voicemail === "string" ? o.voicemail : o.voicemail?.transcript ?? null;
  const status = (o.status ?? o.resolution ?? "").toLowerCase();
  const ai = incoming && (o.aiHandled === true || (typeof o.aiHandled === "string" && /ai|agent|sona/i.test(o.aiHandled)));
  const missed = direction === "incoming" && (t === "call.missed" || t === "call.voicemail.completed" || MISSED_STATUSES.has(status) || (t === "call.completed" && !o.answeredAt && Boolean(o.voicemail)));
  return { kind: "call", eventId: payload.id, callId, direction, missed, from, to: toNum, at: o.createdAt ? new Date(o.createdAt) : new Date(), voicemail: vm ? vm.trim() || null : null, ai };
}

export function parseQuoEvent(payload: { id: string; type: string; data?: { object?: QuoMessage } }): SmsEvent {
  if (payload.type.startsWith("call.")) {
    try {
      const c = parseQuoCallEvent(payload);
      if (c) return c;
    } catch {
      return { kind: "ignored", eventId: payload.id, type: payload.type };
    }
  }
  const o = payload.data?.object;
  if (!o) return { kind: "ignored", eventId: payload.id, type: payload.type };
  const to = Array.isArray(o.to) ? o.to[0] : o.to;
  switch (payload.type) {
    case "message.received":
      return { kind: "inbound", eventId: payload.id, providerMessageId: o.id, from: o.from, to, body: o.body ?? o.text ?? "", media: o.media ?? [], at: o.createdAt ? new Date(o.createdAt) : new Date() };
    case "message.delivered":
      return { kind: "status", eventId: payload.id, providerMessageId: o.id, status: o.status === "failed" || o.status === "undelivered" ? "failed" : "delivered" };
    default:
      return { kind: "ignored", eventId: payload.id, type: payload.type };
  }
}

export const quoProvider: SmsProvider = {
  name: "quo",
  isConfigured: () => Boolean(process.env.QUO_API_KEY),
  async send(input) {
    const key = input.apiKey ?? process.env.QUO_API_KEY;
    if (!key) throw new Error("Quo is not connected");
    const res = await fetch(`${API}/messages`, {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ content: input.body, from: input.fromNumberId || input.from, to: [input.to] }),
    });
    const json = (await res.json().catch(() => ({}))) as { data?: { id?: string; status?: string }; message?: string };
    if (!res.ok) throw new Error(json.message || `Quo returned ${res.status}`);
    return { providerMessageId: json.data?.id ?? null, status: json.data?.status === "sent" ? "sent" : "queued" };
  },
  parseWebhook(raw, headers) {
    const secret = process.env.QUO_WEBHOOK_SECRET;
    if (!secret) throw new Error("QUO_WEBHOOK_SECRET is not set");
    if (!verifyQuoSignature(raw, headers.get("openphone-signature"), secret)) throw new Error("Invalid signature");
    return parseQuoEvent(JSON.parse(raw));
  },
};
