import "server-only";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, organizations, roles, webhookEvents } from "@/server/db/schema";
import { billingProvider, type SubscriptionUpdate } from "@/server/integrations/billing";
import { connectProvider } from "@/server/integrations/payments/connect";
import { assertCan, type Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { appUrl } from "@/lib/app-url";

type OrgBilling = Pick<typeof organizations.$inferSelect, "billingStatus" | "trialEndsAt" | "billingPeriodEnd">;

export type BillingState = { status: string; allowed: boolean; enforced: boolean; trialDaysLeft: number | null; message: string | null };

/**
 * Whether a business may use the app. Billing is only enforced once the platform's Stripe subscription
 * price and webhook are configured; until then everyone has full access.
 */
export function billingState(org: OrgBilling, now = new Date(), parent?: OrgBilling | null): BillingState {
  const enforced = billingProvider().isConfigured();
  // An extra business follows the subscription of the business that pays for it.
  if (org.billingStatus === "addon") {
    if (!parent) return { status: "addon", allowed: !enforced, enforced, trialDaysLeft: null, message: "This business isn't linked to a subscription" };
    const p = billingState(parent, now);
    return { ...p, status: "addon" };
  }
  const days = org.trialEndsAt ? Math.ceil((org.trialEndsAt.getTime() - now.getTime()) / 86400_000) : null;
  const s = org.billingStatus;
  if (s === "exempt" || s === "active") return { status: s, allowed: true, enforced, trialDaysLeft: null, message: null };
  if (s === "trialing") {
    const live = !org.trialEndsAt || org.trialEndsAt > now;
    return { status: s, allowed: live || !enforced, enforced, trialDaysLeft: days, message: live ? `${Math.max(days ?? 0, 0)} day${days === 1 ? "" : "s"} left in your free trial` : "Your free trial has ended" };
  }
  if (s === "past_due") return { status: s, allowed: true, enforced, trialDaysLeft: null, message: "Your last payment didn't go through. Update your card to keep your account active." };
  return { status: s, allowed: !enforced, enforced, trialDaysLeft: null, message: "Your subscription has ended" };
}

/** A business's billing state, reading the paying business for an extra one. */
export async function billingStateOf(organizationId: string, now = new Date()) {
  const db = systemDb();
  const [o] = await db.select().from(organizations).where(eq(organizations.id, organizationId));
  if (!o) throw notFound("Business");
  const [parent] = o.billingParentId ? await db.select().from(organizations).where(eq(organizations.id, o.billingParentId)) : [];
  return { org: o, parent: parent ?? null, state: billingState(o, now, parent ?? null) };
}

/** How many extra businesses a paying business carries. */
export async function extraBusinessCount(parentId: string) {
  const [{ n }] = await systemDb().select({ n: count() }).from(organizations).where(and(eq(organizations.billingParentId, parentId), eq(organizations.billingStatus, "addon"), isNull(organizations.deletedAt)));
  return n;
}

/** Keeps the paying business's Stripe subscription in step with its number of extra businesses. */
export async function syncExtraBusinesses(parentId: string) {
  const [p] = await systemDb().select().from(organizations).where(eq(organizations.id, parentId));
  const p2 = billingProvider();
  if (!p?.billingSubscriptionId || !p2.isConfigured()) return;
  await p2.setExtraBusinesses(p.billingSubscriptionId, await extraBusinessCount(parentId));
}

/**
 * What adding another business would cost this owner: nothing for the platform owner or while billing is off,
 * otherwise the secondary plan on the business that pays.
 */
export async function extraBusinessQuote(userId: string) {
  const parent = await payingBusinessOf(userId);
  const p = billingProvider();
  if (!parent || parent.billingStatus === "exempt" || !p.isConfigured()) return { charged: false as const };
  return { charged: true as const, parentName: parent.name, price: await p.extraBusinessPrice().catch(() => null) };
}

/** The owner's business that pays the main subscription (oldest one they own that isn't an extra). */
export async function payingBusinessOf(userId: string) {
  const owned = await systemDb()
    .select({ id: organizations.id, name: organizations.name, billingStatus: organizations.billingStatus, billingParentId: organizations.billingParentId })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), eq(roles.key, "owner"), isNull(organizations.deletedAt)))
    .orderBy(asc(organizations.createdAt));
  return owned.find((o) => o.billingStatus === "exempt") ?? owned.find((o) => o.billingStatus !== "addon") ?? null;
}

async function orgFor(actor: Actor) {
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  if (!o) throw notFound("Business");
  return o;
}


/** Stripe Checkout for the CRM subscription. Keeps any trial days that are left. */
export async function startSubscription(actor: Actor) {
  assertCan(actor, "settings.billing");
  const p = billingProvider();
  if (!p.isConfigured()) throw precondition("Subscriptions aren't set up on this platform yet.");
  const o = await orgFor(actor);
  if (o.billingStatus === "exempt") throw precondition("This business doesn't need a subscription.");
  if (o.billingStatus === "addon") throw precondition("This business is billed as an extra business on your main business's subscription. Manage billing there.");
  const customerId = await p.ensureCustomer({ id: o.id, name: o.name, email: o.email ?? actor.userEmail, customerId: o.billingCustomerId });
  if (customerId !== o.billingCustomerId) await systemDb().update(organizations).set({ billingCustomerId: customerId }).where(eq(organizations.id, o.id));
  return p.createCheckout({ customerId, organizationId: o.id, trialEnd: o.billingStatus === "trialing" ? o.trialEndsAt : null, extraBusinesses: await extraBusinessCount(o.id), successUrl: `${appUrl()}/billing?done=1`, cancelUrl: `${appUrl()}/billing` });
}

/** Stripe's customer portal: change card, see receipts, cancel. */
export async function billingPortal(actor: Actor) {
  assertCan(actor, "settings.billing");
  const o = await orgFor(actor);
  if (!o.billingCustomerId) throw precondition("There's no subscription yet.");
  return billingProvider().createPortal(o.billingCustomerId, `${appUrl()}/settings/billing`);
}

const STATUS: Record<string, string | undefined> = { active: "active", trialing: "trialing", past_due: "past_due", unpaid: "past_due", canceled: "canceled", incomplete_expired: "canceled", paused: "canceled" };

/** Applies one verified billing webhook exactly once. */
export async function applyBillingUpdate(u: SubscriptionUpdate, payload: unknown) {
  const db = systemDb();
  const [logged] = await db.insert(webhookEvents).values({ provider: "stripe_billing", eventId: u.eventId, type: u.type, payload: payload as object }).onConflictDoNothing().returning({ id: webhookEvents.id });
  if (!logged) return "duplicate";
  const [org] = u.organizationId
    ? await db.select().from(organizations).where(eq(organizations.id, u.organizationId))
    : u.customerId
      ? await db.select().from(organizations).where(eq(organizations.billingCustomerId, u.customerId))
      : [];
  const done = (r: string) => db.update(webhookEvents).set({ processedAt: new Date(), organizationId: org?.id ?? null }).where(and(eq(webhookEvents.provider, "stripe_billing"), eq(webhookEvents.eventId, u.eventId))).then(() => r);
  if (!org) return done("unknown_business");
  // A subscription only ever belongs to the business whose customer it was created for.
  if (org.billingCustomerId && u.customerId && org.billingCustomerId !== u.customerId) return done("customer_mismatch");
  if (org.billingStatus === "exempt") return done("exempt");
  if (org.billingStatus === "addon") return done("addon");
  const set: Partial<typeof organizations.$inferInsert> = { billingCustomerId: u.customerId ?? org.billingCustomerId, billingSubscriptionId: u.subscriptionId ?? org.billingSubscriptionId };
  const status = u.status ? STATUS[u.status] : undefined;
  if (status) set.billingStatus = status;
  if (u.periodEnd) set.billingPeriodEnd = u.periodEnd;
  if (u.status === "trialing" && u.trialEnd) set.trialEndsAt = u.trialEnd;
  await db.update(organizations).set(set).where(eq(organizations.id, org.id));
  // A subscription created after extra businesses were added picks them up once it exists.
  if (set.billingSubscriptionId && !org.billingSubscriptionId) await syncExtraBusinesses(org.id).catch(() => null);
  return done(status ?? "linked");
}

// ---------- Stripe Connect (the business's own Stripe for customer payments) ----------

/** Creates (once) the business's Stripe account and returns Stripe's onboarding link. */
export async function connectStripe(actor: Actor) {
  assertCan(actor, "settings.billing");
  const c = connectProvider();
  if (!c.isConfigured()) throw precondition("Stripe Connect isn't set up on this platform yet.");
  const o = await orgFor(actor);
  let acct = o.stripeAccountId;
  if (!acct) {
    acct = await c.createAccount({ organizationId: o.id, email: o.email ?? actor.userEmail, businessName: o.name, country: "CA" });
    await systemDb().update(organizations).set({ stripeAccountId: acct }).where(eq(organizations.id, o.id));
  }
  return c.onboardingLink(acct, `${appUrl()}/settings/billing?stripe=return`, `${appUrl()}/settings/billing?stripe=refresh`);
}

/** Re-reads the account from Stripe (after onboarding returns), in case the webhook hasn't arrived yet. */
export async function refreshStripeAccount(actor: Actor) {
  const o = await orgFor(actor);
  if (!o.stripeAccountId || !connectProvider().isConfigured()) return null;
  const a = await connectProvider().getAccount(o.stripeAccountId);
  await systemDb().update(organizations).set({ stripeChargesEnabled: a.chargesEnabled, stripeDetailsSubmitted: a.detailsSubmitted }).where(eq(organizations.id, o.id));
  return a;
}
