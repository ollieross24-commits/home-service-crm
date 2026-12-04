import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, organizations, platformStaff, roles, type PlatformRole } from "@/server/db/schema";
import type { Actor } from "../_core/actor";
import { forbidden } from "../_core/errors";

/**
 * Squall's own staff, listed in platform_staff. Each has a role:
 * - owner: everything, including staff and the platform's Stripe and email setup
 * - admin: everything about businesses and people: comp, discounts, suspend, ban, staff below owner
 * - support: edit business details, extend trials, add private notes
 * - viewer: look only
 * Being staff is about the person, not whichever business they have open.
 */
const RANK: Record<PlatformRole, number> = { viewer: 0, support: 1, admin: 2, owner: 3 };

export async function staffRole(userId: string | null | undefined): Promise<PlatformRole | null> {
  if (!userId) return null;
  const [r] = await systemDb().select({ role: platformStaff.role }).from(platformStaff).where(eq(platformStaff.userId, userId));
  return r?.role ?? null;
}

export const roleAtLeast = (role: PlatformRole | null, min: PlatformRole) => role !== null && RANK[role] >= RANK[min];

/** Squall staff with at least this role, or a "not allowed" error. */
export async function requireStaff(actor: Pick<Actor, "userId">, min: PlatformRole = "viewer") {
  const role = await staffRole(actor.userId);
  if (!roleAtLeast(role, min)) throw forbidden(role ? "Your Squall staff role can't do that." : "Only Squall staff can do that.");
  return { userId: actor.userId!, role: role! };
}

/** The platform's own setup (subscriptions, shared email, demo businesses): Squall owners only. */
export async function isPlatformOwner(actor: Pick<Actor, "userId"> | null | undefined) {
  return (await staffRole(actor?.userId)) === "owner";
}

export async function requirePlatformOwner<A extends Actor>(actor: A) {
  await requireStaff(actor, "owner");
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
