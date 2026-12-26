import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { precondition } from "@/server/domain/_core/errors";
import { toE164 } from "@/lib/phone";
import { getConnection, removeConnection, saveConnection } from "../credentials";

/**
 * Calls inside the browser, through the business's own Twilio account. Squall makes itself a key and an "app" there
 * (the address Twilio asks what to do with a call), then brings in the numbers that calls can come from: ones bought
 * at Twilio, and the business's own numbers once somebody there has answered Twilio's check.
 */
export type VoiceNumber = { e164: string; name: string | null; /** Bought at Twilio, or their own number elsewhere. */ own: boolean };
export type VoiceMeta = { accountSid: string; keySid: string; appSid: string; voiceUrl: string; numbers: VoiceNumber[]; at: string };
type VoiceSecret = { authToken: string; keySecret: string };

const HOST = () => process.env.TWILIO_API_URL || "https://api.twilio.com";

async function twilio<T>(sid: string, token: string, path: string, body?: Record<string, string>, method = body ? "POST" : "GET"): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${HOST()}/2010-04-01/Accounts/${sid}${path}`, {
      method,
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: body ? new URLSearchParams(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw precondition("Twilio didn't answer. Try again in a minute.");
  }
  if (res.status === 401) throw precondition("Twilio didn't accept that Account SID and Auth Token. Copy both again from your Twilio Console.");
  const json = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw precondition(json.message ? `Twilio said: ${json.message}` : `Twilio returned ${res.status}. Try again.`);
  return json;
}

type Listed = { phone_number?: string; friendly_name?: string; capabilities?: { voice?: boolean } };

async function numbersAt(sid: string, token: string): Promise<VoiceNumber[]> {
  const [bought, checked] = await Promise.all([
    twilio<{ incoming_phone_numbers?: Listed[] }>(sid, token, "/IncomingPhoneNumbers.json?PageSize=100"),
    twilio<{ outgoing_caller_ids?: Listed[] }>(sid, token, "/OutgoingCallerIds.json?PageSize=100"),
  ]);
  const out = new Map<string, VoiceNumber>();
  const add = (n: Listed, own: boolean) => {
    // Squall only calls Canada and the US, so only those numbers are of use.
    const e164 = n.phone_number?.startsWith("+1") ? toE164(n.phone_number) : null;
    if (!e164 || out.has(e164)) return;
    // "Squall" is what Squall itself writes when it asks Twilio to check a number.
    const name = n.friendly_name && n.friendly_name !== "Squall" && !/^[\d\s()+.-]+$/.test(n.friendly_name) ? n.friendly_name.slice(0, 64) : null;
    out.set(e164, { e164, name, own });
  };
  for (const n of bought.incoming_phone_numbers ?? []) if (n.capabilities?.voice !== false) add(n, false);
  for (const n of checked.outgoing_caller_ids ?? []) add(n, true);
  return [...out.values()];
}

const load = (organizationId: string) => getConnection<VoiceMeta, VoiceSecret>(organizationId, "voice");
async function connected(organizationId: string) {
  const c = await load(organizationId);
  if (!c?.secret) throw precondition("Connect Twilio first.");
  return { meta: c.meta, secret: c.secret };
}

/** Takes back what Squall made in their account. It's theirs, so a failure here never stands in the way. */
async function cleanUp(meta: VoiceMeta, secret: VoiceSecret) {
  await twilio(meta.accountSid, secret.authToken, `/Applications/${meta.appSid}.json`, undefined, "DELETE").catch(() => null);
  await twilio(meta.accountSid, secret.authToken, `/Keys/${meta.keySid}.json`, undefined, "DELETE").catch(() => null);
}

export async function connectVoice(organizationId: string, userId: string | null, input: { accountSid: string; authToken: string }, voiceUrl: string): Promise<VoiceMeta> {
  const sid = input.accountSid.trim();
  const token = input.authToken.trim();
  if (!/^AC[0-9a-f]{32}$/i.test(sid)) throw precondition("The Account SID starts with AC and is 34 characters long.");
  if (!/^[0-9a-z]{32}$/i.test(token)) throw precondition("The Auth Token is 32 letters and numbers. In Twilio, press Show to copy it.");
  const before = await load(organizationId).catch(() => null);
  const numbers = await numbersAt(sid, token);
  const key = await twilio<{ sid: string; secret: string }>(sid, token, "/Keys.json", { FriendlyName: "Squall calls" });
  const app = await twilio<{ sid: string }>(sid, token, "/Applications.json", { FriendlyName: "Squall calls", VoiceUrl: voiceUrl, VoiceMethod: "POST" });
  const meta: VoiceMeta = { accountSid: sid, keySid: key.sid, appSid: app.sid, voiceUrl, numbers, at: new Date().toISOString() };
  await saveConnection(organizationId, "voice", meta, { authToken: token, keySecret: key.secret } satisfies VoiceSecret, userId);
  if (before?.secret) await cleanUp(before.meta, before.secret);
  return meta;
}

/** Reads the numbers again: after buying one, or after answering Twilio's check. */
export async function refreshVoiceNumbers(organizationId: string, userId: string | null): Promise<VoiceNumber[]> {
  const { meta, secret } = await connected(organizationId);
  const numbers = await numbersAt(meta.accountSid, secret.authToken);
  await saveConnection(organizationId, "voice", { ...meta, numbers }, undefined, userId);
  return numbers;
}

/** Twilio rings the number and asks for this code. Only then may calls show it. */
export async function checkOwnNumber(organizationId: string, phone: string): Promise<{ e164: string; code: string }> {
  const { meta, secret } = await connected(organizationId);
  const e164 = toE164(phone);
  if (!e164) throw precondition("Enter a 10-digit phone number.");
  if (meta.numbers.some((n) => n.e164 === e164)) throw precondition("That number is already here.");
  // A few seconds, so the code is on screen before the phone rings.
  const r = await twilio<{ validation_code: string }>(meta.accountSid, secret.authToken, "/OutgoingCallerIds.json", { PhoneNumber: e164, FriendlyName: "Squall", CallDelay: "5" });
  return { e164, code: String(r.validation_code) };
}

export async function disconnectVoice(organizationId: string) {
  const c = await load(organizationId).catch(() => null);
  if (c?.secret) await cleanUp(c.meta, c.secret);
  await removeConnection(organizationId, "voice");
}

/** For pages: which numbers calls can come from. Never the keys. */
export async function voiceStatus(organizationId: string): Promise<{ connected: boolean; numbers: VoiceNumber[] }> {
  const c = await load(organizationId).catch(() => null);
  return { connected: Boolean(c?.secret), numbers: c?.secret ? c.meta.numbers : [] };
}

// Twilio allows letters, digits and underscores in a name, so an id goes without its dashes.
const idToName = (userId: string) => userId.replaceAll("-", "");
export const nameToId = (from: string) => {
  const m = /^client:([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(from);
  return m ? m.slice(1).join("-") : null;
};

const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
export const TOKEN_SECONDS = 3600;

/** Lets one person's browser start calls through Squall's app at Twilio, and nothing else there. */
export function voiceToken(meta: Pick<VoiceMeta, "accountSid" | "keySid" | "appSid">, keySecret: string, userId: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const head = b64({ alg: "HS256", typ: "JWT", cty: "twilio-fpa;v=1" });
  const body = b64({ jti: `${meta.keySid}-${iat}-${randomUUID().slice(0, 8)}`, grants: { identity: idToName(userId), voice: { outgoing: { application_sid: meta.appSid } } }, iat, exp: iat + TOKEN_SECONDS, iss: meta.keySid, sub: meta.accountSid });
  return `${head}.${body}.${createHmac("sha256", keySecret).update(`${head}.${body}`).digest("base64url")}`;
}

export async function tokenFor(organizationId: string, userId: string): Promise<string> {
  const { meta, secret } = await connected(organizationId);
  if (!meta.numbers.length) throw precondition("Import a number before calling from Squall.");
  return voiceToken(meta, secret.keySecret, userId);
}

/** X-Twilio-Signature: HMAC-SHA1 of the address and every field in order, with the account's Auth Token. */
export function verifyTwilioSignature(url: string, params: Record<string, string>, header: string | null, authToken: string): boolean {
  if (!header) return false;
  const data = Object.keys(params).sort().reduce((s, k) => s + k + params[k], url);
  const expected = createHmac("sha1", authToken).update(data).digest();
  const given = Buffer.from(header, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export { load as voiceConnection };
