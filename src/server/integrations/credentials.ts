import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { integrationConnections, platformSettings } from "@/server/db/schema";
import { decrypt, encrypt } from "@/server/security/crypto";

/**
 * Keys and settings saved from inside the app instead of the hosting dashboard. Secrets are encrypted at rest
 * with DATA_ENCRYPTION_KEY and only ever decrypted on the server.
 */

export type PlatformKey = "billing" | "email" | "email_replies" | "email_hook" | `ai:${string}`;

export async function getPlatform<T extends Record<string, unknown>, S = string>(key: PlatformKey): Promise<{ value: T; secret: S | null } | null> {
  const [row] = await systemDb().select().from(platformSettings).where(eq(platformSettings.key, key));
  if (!row) return null;
  return { value: row.value as T, secret: row.secret ? (JSON.parse(decrypt(row.secret)) as S) : null };
}

/** Saves a platform setting. Pass `secret: undefined` to keep the stored one, `null` to clear it. */
export async function setPlatform(key: PlatformKey, value: Record<string, unknown>, secret?: unknown) {
  const enc = secret === undefined ? undefined : secret === null ? null : encrypt(JSON.stringify(secret));
  await systemDb()
    .insert(platformSettings)
    .values({ key, value, secret: enc ?? null })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value, ...(enc !== undefined ? { secret: enc } : {}), updatedAt: sql`now()` } });
}

export async function clearPlatform(key: PlatformKey) {
  await systemDb().delete(platformSettings).where(eq(platformSettings.key, key));
}

export type OrgProvider = "quo" | "email_domain" | "gmail" | "ai" | "social" | "voice";

export async function getConnection<T extends Record<string, unknown>, S = Record<string, string>>(organizationId: string, provider: OrgProvider) {
  const [row] = await systemDb()
    .select()
    .from(integrationConnections)
    .where(and(eq(integrationConnections.organizationId, organizationId), eq(integrationConnections.provider, provider)));
  if (!row) return null;
  return { meta: row.meta as T, secret: row.secret ? (JSON.parse(decrypt(row.secret)) as S) : null, updatedAt: row.updatedAt };
}

export async function saveConnection(organizationId: string, provider: OrgProvider, meta: Record<string, unknown>, secret: unknown, userId: string | null) {
  const enc = secret === undefined ? undefined : secret === null ? null : encrypt(JSON.stringify(secret));
  await systemDb()
    .insert(integrationConnections)
    .values({ organizationId, provider, meta, secret: enc ?? null, connectedBy: userId })
    .onConflictDoUpdate({
      target: [integrationConnections.organizationId, integrationConnections.provider],
      set: { meta, ...(enc !== undefined ? { secret: enc } : {}), connectedBy: userId, updatedAt: sql`now()` },
    });
}

export async function removeConnection(organizationId: string, provider: OrgProvider) {
  await systemDb().delete(integrationConnections).where(and(eq(integrationConnections.organizationId, organizationId), eq(integrationConnections.provider, provider)));
}
