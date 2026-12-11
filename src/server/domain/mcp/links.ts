import "server-only";
import { z } from "zod";
import { and, desc, eq, isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { mcpLinks } from "@/server/db/schema";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { loadActor } from "@/server/auth/context";
import { appUrl } from "@/lib/app-url";
import { defineCommand, query } from "../_core/command";
import { notFound } from "../_core/errors";
import type { Actor } from "../_core/actor";

/**
 * Links that let Claude or ChatGPT use the business. Each acts as the person who made it, with that person's
 * permissions, and only a hash of the secret is stored. The full link is shown once.
 */

export const createMcpLink = defineCommand({
  name: "mcp.createLink",
  permission: "settings.manage",
  input: z.object({ name: z.string().trim().min(1, "Name this link").max(60), allowChanges: z.boolean().default(false) }),
  run: async ({ tx, actor }, input) => {
    if (!actor.userId) throw notFound("User");
    const token = `sq_${generateToken(32)}`;
    const [row] = await tx.insert(mcpLinks).values({ organizationId: actor.organizationId, userId: actor.userId, name: input.name, tokenHash: hashToken(token), allowChanges: input.allowChanges }).returning({ id: mcpLinks.id });
    return { id: row.id, url: `${appUrl()}/api/mcp/${token}` };
  },
});

export const revokeMcpLink = defineCommand({
  name: "mcp.revokeLink",
  permission: "settings.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const rows = await tx.update(mcpLinks).set({ revokedAt: new Date() }).where(and(eq(mcpLinks.id, input.id), eq(mcpLinks.organizationId, actor.organizationId), isNull(mcpLinks.revokedAt))).returning({ id: mcpLinks.id });
    if (!rows.length) throw notFound("Link");
    return {};
  },
});

export const setMcpLinkChanges = defineCommand({
  name: "mcp.setChanges",
  permission: "settings.manage",
  input: z.object({ id: z.uuid(), allowChanges: z.boolean() }),
  run: async ({ tx, actor }, input) => {
    const rows = await tx.update(mcpLinks).set({ allowChanges: input.allowChanges }).where(and(eq(mcpLinks.id, input.id), eq(mcpLinks.organizationId, actor.organizationId), isNull(mcpLinks.revokedAt))).returning({ id: mcpLinks.id });
    if (!rows.length) throw notFound("Link");
    return {};
  },
});

export async function listMcpLinks(actor: Actor) {
  return query(actor, "settings.manage", (tx) =>
    tx
      .select({ id: mcpLinks.id, name: mcpLinks.name, allowChanges: mcpLinks.allowChanges, lastUsedAt: mcpLinks.lastUsedAt, createdAt: mcpLinks.createdAt })
      .from(mcpLinks)
      .where(and(eq(mcpLinks.organizationId, actor.organizationId), isNull(mcpLinks.revokedAt)))
      .orderBy(desc(mcpLinks.createdAt)),
  );
}

/** The person and rules behind a link's secret, or null for unknown, revoked or no-longer-active links. */
export async function resolveMcpLink(token: string): Promise<{ actor: Actor; allowChanges: boolean; linkId: string } | null> {
  if (!/^sq_[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [l] = await systemDb()
    .select({ id: mcpLinks.id, userId: mcpLinks.userId, organizationId: mcpLinks.organizationId, allowChanges: mcpLinks.allowChanges })
    .from(mcpLinks)
    .where(and(eq(mcpLinks.tokenHash, hashToken(token)), isNull(mcpLinks.revokedAt)));
  if (!l) return null;
  const actor = await loadActor(l.userId, l.organizationId);
  // Acts as that person right now: if they were deactivated or moved out of the business the link stops working.
  if (!actor || actor.organizationId !== l.organizationId) return null;
  systemDb().update(mcpLinks).set({ lastUsedAt: new Date() }).where(eq(mcpLinks.id, l.id)).then(() => {}, () => {});
  return { actor, allowChanges: l.allowChanges, linkId: l.id };
}
