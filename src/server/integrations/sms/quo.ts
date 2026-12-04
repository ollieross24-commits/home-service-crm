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

export function parseQuoEvent(payload: { id: string; type: string; data?: { object?: QuoMessage } }): SmsEvent {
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
