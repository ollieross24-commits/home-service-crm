import "server-only";
import { and, count, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { systemDb, type DbOrTx } from "@/server/db/client";
import { clientAccounts, invitations, memberships, organizations } from "@/server/db/schema";
import { precondition } from "../_core/errors";

/**
 * What a client business pays when an agency sold it Squall. Billing asks here first: a client is on its own plan, not
 * one of Squall's team-size plans. Kept apart from the rest of the client code so billing can import it safely.
 */
export async function clientPlanOf(clientOrgId: string) {
  const [r] = await systemDb()
    .select({
      id: clientAccounts.id,
      agencyId: clientAccounts.organizationId,
      agencyName: organizations.name,
      agencyEmail: organizations.email,
      name: clientAccounts.planName,
      cents: clientAccounts.priceCents,
      setupCents: clientAccounts.setupCents,
      setupPaidAt: clientAccounts.setupPaidAt,
      maxPeople: clientAccounts.maxPeople,
      includes: clientAccounts.includes,
      trialDays: clientAccounts.trialDays,
      startedAt: clientAccounts.startedAt,
    })
    .from(clientAccounts)
    .innerJoin(organizations, eq(organizations.id, clientAccounts.organizationId))
    .where(eq(clientAccounts.clientOrgId, clientOrgId));
  return r ?? null;
}

/** People who count towards a client's team. The agency's own staff, there to help, don't. */
export async function clientPeople(clientOrgId: string, db: DbOrTx = systemDb()) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(memberships)
    .where(and(eq(memberships.organizationId, clientOrgId), eq(memberships.status, "active"), sql`not exists (select 1 from platform_staff s where s.user_id = ${memberships.userId})`));
  return Number(n);
}

/** Stops a client's team growing past their plan. Other businesses move up a plan by themselves instead. */
export async function assertSeat(clientOrgId: string, opts: { exceptEmail?: string; countInvites?: boolean } = {}) {
  const plan = await clientPlanOf(clientOrgId);
  if (!plan?.maxPeople) return;
  let used = await clientPeople(clientOrgId);
  if (opts.countInvites) {
    const [{ n }] = await systemDb()
      .select({ n: count() })
      .from(invitations)
      .where(and(eq(invitations.organizationId, clientOrgId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()), opts.exceptEmail ? ne(invitations.email, opts.exceptEmail) : undefined));
    used += Number(n);
  }
  if (used >= plan.maxPeople) throw precondition(`The ${plan.name} plan covers ${plan.maxPeople} ${plan.maxPeople === 1 ? "person" : "people"}. Ask ${plan.agencyName} to move you to a bigger one.`);
}

/** The client's owner has signed in for the first time: the free trial starts now. */
export async function startClient(clientOrgId: string, now = new Date()) {
  const [row] = await systemDb()
    .update(clientAccounts)
    .set({ startedAt: now })
    .where(and(eq(clientAccounts.clientOrgId, clientOrgId), isNull(clientAccounts.startedAt)))
    .returning({ trialDays: clientAccounts.trialDays });
  if (!row) return;
  await systemDb()
    .update(organizations)
    .set({ trialEndsAt: new Date(now.getTime() + row.trialDays * 86400_000) })
    .where(and(eq(organizations.id, clientOrgId), eq(organizations.billingStatus, "trialing")));
}
