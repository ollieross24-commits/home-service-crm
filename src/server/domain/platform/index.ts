import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, organizations, roles } from "@/server/db/schema";
import type { Actor } from "../_core/actor";
import { forbidden } from "../_core/errors";

/**
 * The platform owner is whoever owns the free ("exempt") business: the first business created, plus the owner's
 * own extra businesses. Only they see the Squall admin screen (subscriptions, shared email, demo businesses).
 */
export async function isPlatformOwner(actor: Pick<Actor, "organizationId" | "roleKey" | "userId"> | null | undefined) {
  if (!actor || actor.roleKey !== "owner") return false;
  const [o] = await systemDb().select({ b: organizations.billingStatus }).from(organizations).where(eq(organizations.id, actor.organizationId));
  return o?.b === "exempt";
}

export async function requirePlatformOwner(actor: Actor) {
  if (!(await isPlatformOwner(actor))) throw forbidden("Only the Squall platform owner can do that.");
  return actor;
}

/** Demo businesses the owner can open or remove. */
export async function listDemoBusinesses(userId: string) {
  return systemDb()
    .select({ id: organizations.id, name: organizations.name, createdAt: organizations.createdAt })
    .from(organizations)
    .innerJoin(memberships, eq(memberships.organizationId, organizations.id))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.userId, userId), eq(roles.key, "owner"), sql`${organizations.settings}->>'demo' = 'true'`))
    .orderBy(organizations.createdAt);
}
