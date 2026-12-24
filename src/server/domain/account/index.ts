import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { account, files, memberships, organizations, outboundSubscriptions, platformAudit, roles, session, user } from "@/server/db/schema";
import { billingProvider, billingReady } from "@/server/integrations/billing";
import { storage } from "@/server/integrations/storage";
import type { Actor } from "../_core/actor";
import { forbidden, precondition } from "../_core/errors";
import { staffRole } from "../platform";

/**
 * Deleting things for good.
 * - A business: everything in it is removed (customers, jobs, invoices, files, team access) and its Squall
 *   subscription stops. Only an owner can do it, and the platform owner's own business can't be removed here.
 * - A person's account: their sign-in and personal details are erased. Records they made inside a business
 *   (jobs, notes, pay stubs the business must keep) stay with that business under "Deleted user".
 */

type BusinessRow = { id: string; name: string; status: string; others: number; owners: number };

/** The businesses a person owns, with how many other people are in each and how many owners each has. */
async function ownedBusinesses(userId: string): Promise<BusinessRow[]> {
  const rows = await systemDb()
    .select({
      id: organizations.id,
      name: organizations.name,
      status: organizations.billingStatus,
      others: sql<number>`(select count(*) from memberships x where x.organization_id = "organizations"."id" and x.status = 'active' and x.user_id <> ${userId})::int`,
      owners: sql<number>`(select count(*) from memberships x join roles r on r.id = x.role_id where x.organization_id = "organizations"."id" and x.status = 'active' and r.key = 'owner')::int`,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), eq(roles.key, "owner")));
  return rows;
}

/** What deleting this account would do, shown before anyone confirms. */
export async function accountDeletionPreview(actor: Actor) {
  const owned = await ownedBusinesses(actor.userId!);
  const staff = await staffRole(actor.userId);
  return {
    // Businesses only this person is in: they go too.
    removed: owned.filter((b) => b.others === 0).map((b) => b.name),
    // Businesses with other people where this person is the only owner: hand over first.
    blockedBy: owned.filter((b) => b.others > 0 && b.owners <= 1).map((b) => b.name),
    staffOwner: staff === "owner",
  };
}

async function removeBusiness(orgId: string, byUserId: string, how: string) {
  const db = systemDb();
  const [o] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  if (!o) return;
  // The shop's own customers would go on paying Stripe with nothing left here to stop it.
  const [{ paying }] = await db.select({ paying: sql<number>`count(*)::int` }).from(outboundSubscriptions).where(and(eq(outboundSubscriptions.organizationId, orgId), ne(outboundSubscriptions.status, "ended"), eq(outboundSubscriptions.stopping, false)));
  if (paying) throw precondition(`${paying === 1 ? "Somebody still pays" : `${paying} people still pay`} ${o.name} every month or year through its shop. Stop that first, under Outbound, Shop, Subscriptions, so nobody is charged for something that's gone.`);
  // Stop the Squall subscription first, so nobody is charged for a business that's gone.
  if (o.billingSubscriptionId && (await billingReady())) {
    const p = billingProvider();
    try {
      if (p.cancelNow) await p.cancelNow(o.billingSubscriptionId);
      else await p.setCancelAtPeriodEnd?.(o.billingSubscriptionId, true);
    } catch (e) {
      console.error("cancelling the subscription failed", e);
      throw precondition("Couldn't stop the Squall subscription with Stripe just now, so nothing was deleted. Try again in a minute.");
    }
  }
  const keys = (await db.select({ key: files.storageKey }).from(files).where(eq(files.organizationId, orgId))).map((f) => f.key);
  await db.delete(organizations).where(eq(organizations.id, orgId));
  await db.insert(platformAudit).values({ actorUserId: byUserId, action: "business.deleted", targetType: "business", targetId: orgId, targetName: o.name, detail: { how, files: keys.length } });
  // Stored files go after the rows; a file left behind can't be reached without its row.
  const s = storage();
  for (const k of keys) await s.remove(k).catch((e) => console.error("removing a stored file failed", k, e));
}

/** Deletes the business the person is signed in to. They type its name to confirm. */
export async function deleteBusiness(actor: Actor, confirmName: string) {
  if (actor.roleKey !== "owner") throw forbidden("Only an owner can delete the business.");
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  if (!o) throw precondition("This business is already gone.");
  if (o.billingStatus === "exempt") throw precondition("This is the platform owner's own business, so it can't be deleted here.");
  if (confirmName.trim().toLowerCase() !== o.name.trim().toLowerCase()) throw precondition("Type the business name exactly to confirm.");
  await removeBusiness(o.id, actor.userId!, "owner");
}

/**
 * Deletes the signed-in person's account. Password is checked by the caller. Businesses where they're the only
 * person go too; a business with other people and no other owner has to be handed over or deleted first.
 */
export async function deleteMyAccount(actor: Actor) {
  const userId = actor.userId!;
  const preview = await accountDeletionPreview(actor);
  if (preview.staffOwner) throw precondition("You're a Squall platform owner. Make someone else an owner in Squall admin first.");
  if (preview.blockedBy.length) throw precondition(`You're the only owner of ${preview.blockedBy.join(", ")}. Make someone else an owner there, or delete the business first.`);
  const owned = await ownedBusinesses(userId);
  for (const b of owned) {
    if (b.others > 0) continue;
    if (b.status === "exempt") throw precondition("Your account owns the platform owner's own business, so it can't be deleted here.");
  }
  for (const b of owned) if (b.others === 0) await removeBusiness(b.id, userId, "account deleted");

  const db = systemDb();
  await db.transaction(async (tx) => {
    await tx.update(memberships).set({ status: "deactivated" }).where(eq(memberships.userId, userId));
    await tx.delete(session).where(eq(session.userId, userId));
    await tx.delete(account).where(eq(account.userId, userId));
    await tx
      .update(user)
      .set({ name: "Deleted user", email: `deleted-${userId}@deleted.invalid`, image: null, emailVerified: false, bannedAt: new Date(), banReason: "Account deleted by its owner" })
      .where(eq(user.id, userId));
    await tx.insert(platformAudit).values({ actorUserId: userId, action: "account.deleted", targetType: "person", targetId: userId, targetName: null, detail: { businessesRemoved: preview.removed.length } });
  });
}

/** Used by tests: the businesses a person is still in. */
export async function activeMembershipsFor(userId: string) {
  return systemDb().select({ organizationId: memberships.organizationId }).from(memberships).where(and(eq(memberships.userId, userId), ne(memberships.status, "deactivated")));
}
