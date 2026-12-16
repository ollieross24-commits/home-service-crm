import "server-only";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { messagingNumbers, organizations } from "@/server/db/schema";
import { toE164 } from "@/lib/phone";
import { getConnection, removeConnection, saveConnection } from "../credentials";
import { listMyBusinesses } from "@/server/domain/organizations";

const API = "https://api.openphone.com/v1";

/**
 * A business connecting its own Quo account. Quo only offers API keys (no "sign in with Quo" for other apps),
 * so the owner pastes a key once. From it we read their phone numbers and ask Quo to send texts to this
 * business's own webhook address. If Quo doesn't hand back a signing secret, the owner pastes that too.
 */
export type QuoMeta = { numbers: number; webhookId: string | null; webhookUrl: string; needsSecret: boolean; at: string; /** Extra webhooks for calls, voicemail transcripts and summaries (missed-call texts). */ callHooks?: { id: string; path: string }[] };
export type QuoSecret = { apiKey: string; webhookKey?: string; /** Signing keys of the call webhooks: each Quo webhook has its own. */ extraKeys?: string[] };

/** Quo has separate webhook endpoints for calls, transcripts and summaries, each with its own signing key. */
const CALL_HOOKS: { path: string; events: string[] }[] = [
  { path: "/webhooks/calls", events: ["call.completed"] },
  { path: "/webhooks/call-transcripts", events: ["call.transcript.completed"] },
  { path: "/webhooks/call-summaries", events: ["call.summary.completed"] },
];

async function quo<T>(apiKey: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: apiKey, "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const json = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (res.status === 401 || res.status === 403) throw new Error("Quo didn't accept that API key. Check you copied all of it.");
  if (!res.ok) throw new Error(json.message || `Quo returned ${res.status}`);
  return json;
}

type QuoNumber = { id: string; number?: string; phoneNumber?: string; formattedNumber?: string; name?: string };

export async function connectQuo(organizationId: string, userId: string | null, apiKey: string, webhookUrl: string, pick?: string[]) {
  const key = apiKey.trim();
  if (key.length < 16 || /\s/.test(key)) throw new Error("That doesn't look like a Quo API key.");
  const list = await quo<{ data?: QuoNumber[] }>(key, "/phone-numbers");
  let nums = (list.data ?? []).map((n) => ({ id: n.id, e164: toE164(n.number ?? n.phoneNumber ?? n.formattedNumber ?? ""), name: n.name ?? null })).filter((n): n is { id: string; e164: string; name: string | null } => Boolean(n.e164));
  if (!nums.length) throw new Error("This Quo account has no phone numbers yet. Add one in Quo, then connect again.");
  // A business that borrows an account it shares with another business picks which of its numbers to use.
  if (pick) {
    nums = nums.filter((n) => pick.includes(n.id));
    if (!nums.length) throw new Error("Choose at least one number for this business.");
  }

  // A number belongs to one business. One that was disconnected, or that sits in another business this same person
  // owns, can move here (they've just proved control of it with the key). Anyone else's is left alone.
  const db = systemDb();
  const owned = userId ? new Set((await listMyBusinesses(userId)).filter((b) => b.roleKey === "owner").map((b) => b.id)) : new Set<string>();
  for (const n of nums) {
    const [taken] = await db.select({ org: messagingNumbers.organizationId, active: messagingNumbers.active }).from(messagingNumbers).where(and(eq(messagingNumbers.provider, "quo"), eq(messagingNumbers.e164, n.e164)));
    if (taken && taken.org !== organizationId && taken.active && !owned.has(taken.org)) {
      const [other] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, taken.org));
      throw new Error(`${n.e164} is already connected to ${other?.name ? `"${other.name}"` : "another business"} in Squall, and you don't own that business. Ask its owner to disconnect Quo there first.`);
    }
  }
  for (const n of nums) {
    await db
      .insert(messagingNumbers)
      .values({ organizationId, provider: "quo", e164: n.e164, providerNumberId: n.id, label: n.name, active: true })
      .onConflictDoUpdate({ target: [messagingNumbers.provider, messagingNumbers.e164], set: { organizationId, providerNumberId: n.id, label: n.name, active: true } });
  }

  // Replace an earlier Squall webhook (its secret can't be read back), then make a fresh one.
  const prev = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo").catch(() => null);
  if (prev?.meta.webhookId && prev.secret?.apiKey) await quo(prev.secret.apiKey, `/webhooks/${prev.meta.webhookId}`, { method: "DELETE" }).catch(() => null);
  for (const h of prev?.meta.callHooks ?? []) if (prev?.secret?.apiKey) await quo(prev.secret.apiKey, `${h.path}/${h.id}`, { method: "DELETE" }).catch(() => null);
  let webhookId: string | null = null;
  let webhookKey: string | undefined;
  try {
    const hook = await quo<{ data?: { id?: string; key?: string; signingKey?: string; secret?: string } }>(key, "/webhooks/messages", {
      method: "POST",
      body: JSON.stringify({ url: webhookUrl, events: ["message.received", "message.delivered"], label: "Squall" }),
    });
    webhookId = hook.data?.id ?? null;
    webhookKey = hook.data?.key ?? hook.data?.signingKey ?? hook.data?.secret;
  } catch {
    // Some Quo plans or keys can't create webhooks through the API; the owner adds it in Quo instead.
  }
  // Call events power the missed-call text. Each is optional: a plan or key that can't make them just never gets call events.
  const callHooks: { id: string; path: string }[] = [];
  const extraKeys: string[] = [];
  for (const h of CALL_HOOKS) {
    try {
      const hook = await quo<{ data?: { id?: string; key?: string; signingKey?: string; secret?: string } }>(key, h.path, { method: "POST", body: JSON.stringify({ url: webhookUrl, events: h.events, label: "Squall calls" }) });
      const k = hook.data?.key ?? hook.data?.signingKey ?? hook.data?.secret;
      if (hook.data?.id) callHooks.push({ id: hook.data.id, path: h.path });
      if (k) extraKeys.push(k);
    } catch {
      // Not available on this plan or key.
    }
  }
  const meta: QuoMeta = { numbers: nums.length, webhookId, webhookUrl, needsSecret: !webhookKey, at: new Date().toISOString(), callHooks };
  await saveConnection(organizationId, "quo", meta, { apiKey: key, webhookKey, extraKeys } satisfies QuoSecret, userId);
  return meta;
}

/** When Quo didn't return the webhook's signing secret: the owner copies it from Quo's webhook page. */
export async function saveQuoWebhookSecret(organizationId: string, secret: string) {
  const c = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo");
  if (!c?.secret) throw new Error("Connect Quo first.");
  const s = secret.trim();
  if (!/^[A-Za-z0-9+/=]{16,}$/.test(s)) throw new Error("That doesn't look like a Quo signing secret.");
  await saveConnection(organizationId, "quo", { ...c.meta, needsSecret: false }, { ...c.secret, webhookKey: s }, null);
}

export async function disconnectQuo(organizationId: string) {
  const c = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo").catch(() => null);
  if (c?.meta.webhookId && c.secret?.apiKey) await quo(c.secret.apiKey, `/webhooks/${c.meta.webhookId}`, { method: "DELETE" }).catch(() => null);
  for (const h of c?.meta.callHooks ?? []) if (c?.secret?.apiKey) await quo(c.secret.apiKey, `${h.path}/${h.id}`, { method: "DELETE" }).catch(() => null);
  await removeConnection(organizationId, "quo");
  await systemDb().update(messagingNumbers).set({ active: false }).where(and(eq(messagingNumbers.organizationId, organizationId), eq(messagingNumbers.provider, "quo")));
}

/** The Quo key a business sends with: its own connection, or the platform-wide one from the environment. */
export async function quoKeyFor(organizationId: string) {
  const c = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo").catch(() => null);
  return c?.secret?.apiKey ?? process.env.QUO_API_KEY ?? null;
}

export async function quoStatus(organizationId: string) {
  const c = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo").catch(() => null);
  if (c) return { connected: true, own: true, receiving: Boolean(c.secret?.webhookKey), calls: (c.meta.callHooks?.length ?? 0) > 0 && (c.secret?.extraKeys?.length ?? 0) > 0, meta: c.meta };
  const env = Boolean(process.env.QUO_API_KEY);
  return { connected: env, own: false, receiving: env && Boolean(process.env.QUO_WEBHOOK_SECRET), calls: false, meta: null };
}

/** Adds the call webhooks to a business that connected Quo before missed-call texts existed, using the key it already saved. */
export async function enableQuoCallEvents(organizationId: string) {
  const c = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo");
  if (!c?.secret?.apiKey) throw new Error("Connect Quo first.");
  const key = c.secret.apiKey;
  const callHooks: { id: string; path: string }[] = [];
  const extraKeys: string[] = [];
  for (const h of CALL_HOOKS) {
    try {
      const hook = await quo<{ data?: { id?: string; key?: string; signingKey?: string; secret?: string } }>(key, h.path, { method: "POST", body: JSON.stringify({ url: c.meta.webhookUrl, events: h.events, label: "Squall calls" }) });
      const k = hook.data?.key ?? hook.data?.signingKey ?? hook.data?.secret;
      if (hook.data?.id) callHooks.push({ id: hook.data.id, path: h.path });
      if (k) extraKeys.push(k);
    } catch {
      // Not available on this plan or key.
    }
  }
  if (!callHooks.length) throw new Error("Quo wouldn't create call webhooks for this key. Your Quo plan may not include them.");
  await saveConnection(organizationId, "quo", { ...c.meta, callHooks: [...(c.meta.callHooks ?? []), ...callHooks] }, { ...c.secret, extraKeys: [...(c.secret.extraKeys ?? []), ...extraKeys] }, null);
  return callHooks.length;
}

/**
 * Self-heal for a business that has Quo connected but no active business number on file (a number can be missed at
 * connect time, deactivated, or moved to a sibling business). Reads the numbers from Quo with the saved key and adds the
 * ones that aren't actively held by another business. Does nothing when a number is already active.
 */
export async function ensureQuoNumbers(organizationId: string, userId?: string | null) {
  const db = systemDb();
  const [have] = await db.select({ id: messagingNumbers.id }).from(messagingNumbers).where(and(eq(messagingNumbers.organizationId, organizationId), eq(messagingNumbers.provider, "quo"), eq(messagingNumbers.active, true))).limit(1);
  if (have) return 0;
  const c = await getConnection<QuoMeta, QuoSecret>(organizationId, "quo").catch(() => null);
  if (!c?.secret?.apiKey) return 0;
  const list = await quo<{ data?: QuoNumber[] }>(c.secret.apiKey, "/phone-numbers");
  // Same rule as connecting: a number held by another business moves here only when the sender owns that business too.
  const owned = userId ? new Set((await listMyBusinesses(userId)).filter((b) => b.roleKey === "owner").map((b) => b.id)) : new Set<string>();
  let added = 0;
  for (const n of list.data ?? []) {
    const e164 = toE164(n.number ?? n.phoneNumber ?? n.formattedNumber ?? "");
    if (!e164) continue;
    const [taken] = await db.select({ org: messagingNumbers.organizationId, active: messagingNumbers.active }).from(messagingNumbers).where(and(eq(messagingNumbers.provider, "quo"), eq(messagingNumbers.e164, e164)));
    if (taken && taken.org !== organizationId && taken.active && !owned.has(taken.org)) continue;
    await db
      .insert(messagingNumbers)
      .values({ organizationId, provider: "quo", e164, providerNumberId: n.id, label: n.name ?? null, active: true })
      .onConflictDoUpdate({ target: [messagingNumbers.provider, messagingNumbers.e164], set: { organizationId, providerNumberId: n.id, label: n.name ?? null, active: true } });
    added++;
  }
  return added;
}

export type QuoCarryOver = { fromId: string; fromName: string; numbers: { id: string; e164: string; name: string | null; heldBy: string | null; canTake: boolean }[] };

/**
 * A business with no Quo of its own, whose owner already connected Quo in another business: the key carries over so
 * they only choose which number this business uses. Returns null when there is nothing to carry over.
 */
export async function quoCarryOver(organizationId: string, userId: string | null): Promise<QuoCarryOver | null> {
  if (!userId) return null;
  if (await getConnection<QuoMeta, QuoSecret>(organizationId, "quo").catch(() => null)) return null;
  const mine = (await listMyBusinesses(userId)).filter((b) => b.roleKey === "owner" && b.id !== organizationId);
  for (const b of mine) {
    const c = await getConnection<QuoMeta, QuoSecret>(b.id, "quo").catch(() => null);
    if (!c?.secret?.apiKey) continue;
    const list = await quo<{ data?: QuoNumber[] }>(c.secret.apiKey, "/phone-numbers").catch(() => null);
    if (!list) continue;
    const owned = new Set(mine.map((m) => m.id));
    const db = systemDb();
    const numbers = [];
    for (const n of list.data ?? []) {
      const e164 = toE164(n.number ?? n.phoneNumber ?? n.formattedNumber ?? "");
      if (!e164) continue;
      const [held] = await db.select({ org: messagingNumbers.organizationId, name: organizations.name }).from(messagingNumbers).innerJoin(organizations, eq(organizations.id, messagingNumbers.organizationId)).where(and(eq(messagingNumbers.provider, "quo"), eq(messagingNumbers.e164, e164), eq(messagingNumbers.active, true)));
      numbers.push({ id: n.id, e164, name: n.name ?? null, heldBy: held && held.org !== organizationId ? held.name : null, canTake: !held || held.org === organizationId || owned.has(held.org) });
    }
    return { fromId: b.id, fromName: b.name, numbers };
  }
  return null;
}

/** Connects this business using the key from another business the same person owns, with only the chosen numbers. */
export async function connectQuoFromSibling(organizationId: string, userId: string, fromId: string, numberIds: string[], webhookUrl: string) {
  const owned = (await listMyBusinesses(userId)).filter((b) => b.roleKey === "owner").map((b) => b.id);
  if (!owned.includes(organizationId) || !owned.includes(fromId)) throw new Error("You can only borrow Quo from a business you own.");
  const c = await getConnection<QuoMeta, QuoSecret>(fromId, "quo");
  if (!c?.secret?.apiKey) throw new Error("That business no longer has Quo connected.");
  return connectQuo(organizationId, userId, c.secret.apiKey, webhookUrl, numberIds);
}
