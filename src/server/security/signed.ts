import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Links that carry an id nobody else can make up (stop emails, move a booking). Each use has its own `purpose`, so a
 * signature made for one kind of link is worthless on another.
 */
function key() {
  const s = process.env.BETTER_AUTH_SECRET;
  if (!s && process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET is not set");
  return s ?? "dev-secret";
}

const mac = (purpose: string, id: string) => createHmac("sha256", key()).update(`${purpose}:${id}`).digest("base64url").slice(0, 32);

/** A uuid in 22 characters instead of 36, for links that go in texts. */
export const shortId = (uuid: string) => Buffer.from(uuid.replaceAll("-", ""), "hex").toString("base64url");
export function longId(short: string): string | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(short)) return null;
  const h = Buffer.from(short, "base64url").toString("hex");
  return h.length === 32 ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : null;
}

export const signId = (purpose: string, uuid: string) => `${shortId(uuid)}.${mac(purpose, uuid)}`;

const hour = (now: number) => Math.floor(now / 3600_000);
/** A signed id that stops working within one to two hours, for a step that follows straight on from another. */
export const signBrief = (purpose: string, uuid: string, now = Date.now()) => signId(`${purpose}@${hour(now)}`, uuid);
export const readBrief = (purpose: string, token: unknown, now = Date.now()) => readSignedId(`${purpose}@${hour(now)}`, token) ?? readSignedId(`${purpose}@${hour(now) - 1}`, token);

/** The id inside a signed link, or null when it was changed or made for something else. */
export function readSignedId(purpose: string, token: unknown): string | null {
  if (typeof token !== "string") return null;
  const [s, sig, extra] = token.split(".");
  const id = extra === undefined && s ? longId(s) : null;
  if (!id || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(mac(purpose, id));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}
