import "server-only";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations, webhookEvents } from "@/server/db/schema";
import { billingProvider, billingReady, type SubscriptionUpdate } from "@/server/integrations/billing";
import { planFor } from "@/lib/squall-plans";
import { memberships } from "@/server/db/schema";
import { count } from "drizzle-orm";
import { connectProvider } from "@/server/integrations/payments/connect";
import { assertCan, type Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { appUrl } from "@/lib/app-url";

type OrgBilling = Pick<typeof organizations.$inferSelect, "billingStatus" | "trialEndsAt" | "billingPeriodEnd">;

/** Businesses that never pay: the platform owner's own ("exempt") and ones Squall gives away ("comped", demos). */
export const freeStatus = (s: string) => s === "exempt" || s === "comped";

export type BillingState = { status: string; allowed: boolean; enforced: boolean; trialDaysLeft: number | null; message: string | null };

/**
 * Whether a business may use the app. Billing is only enforced once the platform's Stripe subscription
 * price and webhook are configured; until then everyone has full access. Pages pass `await billingReady()`
 * as `enforced`, since subscriptions can be switched on from inside the app.
 */
export function billingState(org: OrgBilling, now = new Date(), enforced = billingProvider().isConfigured()): BillingState {
  const days = org.trialEndsAt ? Math.ceil((org.trialEndsAt.getTime() - now.getTime()) / 86400_000) : null;
  const s = org.billingStatus;
  if (freeStatus(s) || s === "active") return { status: s, allowed: true, enforced, trialDaysLeft: null, message: null };
  if (s === "trialing") {
    const live = !org.trialEndsAt || org.trialEndsAt > now;
    return { status: s, allowed: live || !enforced, enforced, trialDaysLeft: days, message: live ? `${Math.max(days ?? 0, 0)} day${days === 1 ? "" : "s"} left in your free trial` : "Your free trial has ended" };
  }
  if (s === "past_due") return { status: s, allowed: true, enforced, trialDaysLeft: null, message: "Your last payment didn't go through. Update your card to keep your account active." };
  return { status: s, allowed: !enforced, enforced, trialDaysLeft: null, message: "Your subscription has ended" };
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
  if (!(await billingReady())) throw precondition("Subscriptions aren't set up on this platform yet.");
  const o = await orgFor(actor);
  if (freeStatus(o.billingStatus)) throw precondition("This business doesn't need a subscription.");
  const customerId = await p.ensureCustomer({ id: o.id, name: o.name, email: o.email ?? actor.userEmail, customerId: o.billingCustomerId });
  if (customerId !== o.billingCustomerId) await systemDb().update(organizations).set({ billingCustomerId: customerId }).where(eq(organizations.id, o.id));
  const plan = planFor(o.industries, await activePeople(o.id));
  return p.createCheckout({ customerId, organizationId: o.id, plan: plan.key, couponId: o.billingCouponId, trialEnd: o.billingStatus === "trialing" ? o.trialEndsAt : null, successUrl: `${appUrl()}/billing?done=1`, cancelUrl: `${appUrl()}/billing` });
}

async function activePeople(orgId: string) {
  const [{ n }] = await systemDb().select({ n: count() }).from(memberships).where(and(eq(memberships.organizationId, orgId), eq(memberships.status, "active")));
  return Number(n);
}

/** The plan a business is on (or would be on), for the billing page. */
export async function currentPlan(orgId: string) {
  const o = (await systemDb().select().from(organizations).where(eq(organizations.id, orgId)))[0];
  if (!o) throw notFound("Business");
  const people = await activePeople(orgId);
  return { plan: planFor(o.industries, people), people };
}

/**
 * Keeps a running subscription on the right plan when people join or leave. Never throws: a failed change is
 * logged and tried again the next time the team changes.
 */
export async function syncPlan(orgId: string) {
  try {
    const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, orgId));
    if (!o?.billingSubscriptionId || freeStatus(o.billingStatus) || o.billingStatus === "canceled") return false;
    if (!(await billingReady())) return false;
    const plan = planFor(o.industries, await activePeople(orgId));
    return (await billingProvider().changePlan?.(o.billingSubscriptionId, plan.key)) ?? false;
  } catch (e) {
    console.error("billing plan sync failed", e);
    return false;
  }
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
  if (freeStatus(org.billingStatus)) return done("exempt");
  const set: Partial<typeof organizations.$inferInsert> = { billingCustomerId: u.customerId ?? org.billingCustomerId, billingSubscriptionId: u.subscriptionId ?? org.billingSubscriptionId };
  const status = u.status ? STATUS[u.status] : undefined;
  if (status) set.billingStatus = status;
  if (u.periodEnd) set.billingPeriodEnd = u.periodEnd;
  if (u.status === "trialing" && u.trialEnd) set.trialEndsAt = u.trialEnd;
  await db.update(organizations).set(set).where(eq(organizations.id, org.id));
  return done(status ?? "linked");
}

// ---------- Stripe Connect (the business's own Stripe for customer payments) ----------

/** Creates (once) the business's Stripe account and returns Stripe's onboarding link. */
export async function connectStripe(actor: Actor) {
  assertCan(actor, "settings.billing");
  const c = connectProvider();
  if (!c.isConfigured()) throw precondition("Stripe Connect isn't set up on this platform yet.");
  const o = await orgFor(actor);
  if (o.settings.demo) throw precondition("This is a demo business, so it can't take real card payments.");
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
