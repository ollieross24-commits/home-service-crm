import "server-only";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { clientAccounts, memberships, organizations, roles, webhookEvents } from "@/server/db/schema";
import { billingProvider, billingReady, type SubscriptionUpdate } from "@/server/integrations/billing";
import { SQUALL_PLANS, planFor, smallestPlanFor } from "@/lib/squall-plans";
import { connectProvider } from "@/server/integrations/payments/connect";
import { assertCan, type Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { appUrl } from "@/lib/app-url";
import { clientPeople, clientPlanOf } from "../clients/plan";

type OrgBilling = Pick<typeof organizations.$inferSelect, "billingStatus" | "trialEndsAt" | "billingPeriodEnd">;

/** Businesses that never pay: the platform owner's own ("exempt") and ones Squall gives away ("comped", demos). */
export const freeStatus = (s: string) => s === "exempt" || s === "comped";

export type BillingState = { status: string; allowed: boolean; enforced: boolean; trialDaysLeft: number | null; message: string | null };

/**
 * Whether a business may use the app. Billing is only enforced once the platform's Stripe subscription
 * price and webhook are configured; until then everyone has full access. Pages pass `await billingReady()`
 * as `enforced`, since subscriptions can be switched on from inside the app.
 */
export function billingState(org: OrgBilling, now = new Date(), enforced = billingProvider().isConfigured(), parent?: OrgBilling | null): BillingState {
  // An extra business follows the subscription of the business that pays for it.
  if (org.billingStatus === "addon") {
    if (!parent) return { status: "addon", allowed: !enforced, enforced, trialDaysLeft: null, message: "This business isn't linked to a subscription" };
    const p = billingState(parent, now, enforced);
    return { ...p, status: "addon" };
  }
  const days = org.trialEndsAt ? Math.ceil((org.trialEndsAt.getTime() - now.getTime()) / 86400_000) : null;
  const s = org.billingStatus;
  if (freeStatus(s) || s === "active") return { status: s, allowed: true, enforced, trialDaysLeft: null, message: null };
  if (s === "trialing") {
    const live = !org.trialEndsAt || org.trialEndsAt > now;
    return { status: s, allowed: live || !enforced, enforced, trialDaysLeft: days, message: live && days === null ? "Free trial" : live ? `${Math.max(days ?? 0, 0)} day${days === 1 ? "" : "s"} left in your free trial` : "Your free trial has ended" };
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
  return { org: o, parent: parent ?? null, state: billingState(o, now, await billingReady(), parent ?? null) };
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
  if (!p?.billingSubscriptionId || !(await billingReady())) return;
  await p2.setExtraBusinesses?.(p.billingSubscriptionId, await extraBusinessCount(parentId));
}

/**
 * What adding another business would cost this owner: nothing for the platform owner or while billing is off,
 * otherwise the secondary plan on the business that pays.
 */
export async function extraBusinessQuote(userId: string) {
  const parent = await payingBusinessOf(userId);
  const p = billingProvider();
  if (!parent || freeStatus(parent.billingStatus) || !(await billingReady())) return { charged: false as const };
  return { charged: true as const, parentName: parent.name, price: (await p.extraBusinessPrice?.().catch(() => null)) ?? null };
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
  if (!(await billingReady())) throw precondition("Subscriptions aren't set up on this platform yet.");
  const o = await orgFor(actor);
  if (freeStatus(o.billingStatus)) throw precondition("This business doesn't need a subscription.");
  if (o.billingStatus === "addon") throw precondition("This business is billed as an extra business on your main business's subscription. Manage billing there.");
  const customerId = await p.ensureCustomer({ id: o.id, name: o.name, email: o.email ?? actor.userEmail, customerId: o.billingCustomerId });
  if (customerId !== o.billingCustomerId) await systemDb().update(organizations).set({ billingCustomerId: customerId }).where(eq(organizations.id, o.id));
  const client = await clientPlanOf(o.id);
  const plan = planFor(o.industries, await activePeople(o.id), o.settings.plan);
  return p.createCheckout({ customerId, organizationId: o.id, plan: plan.key, custom: client ? { name: client.name, cents: client.cents, setupCents: client.setupPaidAt ? 0 : client.setupCents } : null, couponId: o.billingCouponId, trialEnd: o.billingStatus === "trialing" ? o.trialEndsAt : null, extraBusinesses: await extraBusinessCount(o.id), successUrl: `${appUrl()}/billing?done=1`, cancelUrl: `${appUrl()}/billing` });
}

async function activePeople(orgId: string) {
  const [{ n }] = await systemDb().select({ n: count() }).from(memberships).where(and(eq(memberships.organizationId, orgId), eq(memberships.status, "active")));
  return Number(n);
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
    // A client's price is agreed with their agency and doesn't follow the team size.
    if (await clientPlanOf(orgId)) return false;
    const plan = planFor(o.industries, await activePeople(orgId), o.settings.plan);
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
  return billingProvider().createPortal(o.billingCustomerId, `${appUrl()}/settings/plan`);
}

const INCLUDES: Record<string, string[]> = {
  squall_service_solo: ["Customers, scheduling and jobs", "Estimates, invoices and card payments", "Texts, email and automations", "Door-to-door map and website forms"],
  squall_service_team: ["Everything in Solo", "Up to 5 active people", "Team schedule and time tracking", "Payroll and commission"],
  squall_service_crew: ["Everything in Team", "6 to 15 active people", "Crews", "Team leaderboards"],
  squall_vending: ["Any team size", "Locations, machines and stock", "Routes and restocking", "Profit and host payouts"],
};
const HOW_TO: Record<string, string> = { squall_service_solo: "With just you", squall_service_team: "With 2 to 5 active people", squall_service_crew: "With 6 to 15 active people" };

/** Everything the Plan settings page shows: the plan the business is on, what it costs, and the other plans. */
export async function planOverview(actor: Actor, now = new Date()) {
  const o = await orgFor(actor);
  const client = await clientPlanOf(o.id);
  const people = client ? await clientPeople(o.id) : await activePeople(o.id);
  const plan = client ? { key: "client", name: client.name, cents: client.cents } : planFor(o.industries, people, o.settings.plan);
  const enforced = await billingReady();
  const { parent } = await billingStateOf(o.id, now);
  const st = billingState(o, now, enforced, parent);
  const free = freeStatus(o.billingStatus);
  const vendingOnly = plan.key === "squall_vending";
  const idx = SQUALL_PLANS.findIndex((p) => p.key === plan.key);
  const next = !client && !vendingOnly && idx < 2 ? { name: SQUALL_PLANS[idx + 1].name, from: SQUALL_PLANS[idx].max + 1 } : null;
  const discountLive = o.discountPercent && (!o.discountUntil || o.discountUntil > now);
  let subscription: { cancelAtPeriodEnd: boolean; periodEnd: Date | null } | null = null;
  if (enforced && o.billingSubscriptionId && !free && o.billingStatus !== "canceled") {
    subscription = await billingProvider()
      .getSubscription?.(o.billingSubscriptionId)
      .catch((e) => {
        console.error("reading the subscription failed", e);
        return null;
      }) ?? null;
  }
  return {
    name: o.name,
    industries: o.industries,
    status: o.billingStatus,
    free,
    /** For an extra business: the business whose subscription pays for it. */
    paidBy: o.billingStatus === "addon" ? (parent?.name ?? null) : null,
    enforced,
    locked: !st.allowed,
    message: st.message,
    trialEndsAt: o.trialEndsAt,
    periodEnd: subscription?.periodEnd ?? o.billingPeriodEnd,
    customerId: o.billingCustomerId,
    people,
    /** Sold by an agency: the plan is theirs, and only they change it. */
    client: client ? { agency: client.agencyName, email: client.agencyEmail, includes: client.includes, maxPeople: client.maxPeople, setupCents: client.setupPaidAt ? 0 : client.setupCents } : null,
    plan: { key: plan.key as string, name: plan.name as string, cents: plan.cents as number },
    next,
    discountPercent: discountLive ? o.discountPercent : null,
    discountUntil: discountLive ? o.discountUntil : null,
    subscription,
    plans: SQUALL_PLANS.map((p) => ({
      key: p.key as string,
      name: p.name as string,
      cents: p.cents as number,
      people: p.people as string,
      current: p.key === plan.key,
      /** The owner can move to this plan: a service plan big enough for the team, for a service business. */
      choosable: !vendingOnly && p.key !== "squall_vending" && p.max >= smallestPlanFor(o.industries, people).max,
      includes: INCLUDES[p.key],
      howTo: p.key === "squall_vending" ? "For businesses that only run vending." : vendingOnly ? "For service businesses." : HOW_TO[p.key],
    })),
  };
}

/** Saves the plan the owner picked and moves a running subscription onto it. */
export async function choosePlan(actor: Actor, key: string) {
  assertCan(actor, "settings.billing");
  const o = await orgFor(actor);
  const client = await clientPlanOf(o.id);
  if (client) throw precondition(`Your plan comes from ${client.agencyName}. Ask them to change it.`);
  const people = await activePeople(o.id);
  const min = smallestPlanFor(o.industries, people);
  const pick = SQUALL_PLANS.find((p) => p.key === key);
  if (!pick) throw precondition("That plan doesn't exist.");
  if (min.key === "squall_vending" || pick.key === "squall_vending") {
    if (pick.key !== min.key) throw precondition(min.key === "squall_vending" ? "Vending-only businesses are on the Vending plan." : "The Vending plan is for businesses that only run vending.");
  } else if (pick.max < min.max) {
    throw precondition(`Your team has ${people} active people, so the smallest plan that fits is ${min.name.replace(/^Service · /, "")}.`);
  }
  await withSystemTenant(actor, (tx) => tx.update(organizations).set({ settings: { ...o.settings, plan: pick.key } }).where(eq(organizations.id, o.id)));
  await syncPlan(o.id);
  return pick;
}

/** Stops the subscription renewing at the end of this period, or undoes that. */
export async function setPlanCancelled(actor: Actor, cancel: boolean) {
  assertCan(actor, "settings.billing");
  const o = await orgFor(actor);
  if (!o.billingSubscriptionId || freeStatus(o.billingStatus) || o.billingStatus === "canceled") throw precondition("There's no subscription to cancel.");
  const p = billingProvider();
  if (!p.setCancelAtPeriodEnd || !(await billingReady())) throw precondition("Subscriptions aren't set up on this platform yet.");
  await p.setCancelAtPeriodEnd(o.billingSubscriptionId, cancel);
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
  if (org.billingStatus === "addon") return done("addon");
  const set: Partial<typeof organizations.$inferInsert> = { billingCustomerId: u.customerId ?? org.billingCustomerId, billingSubscriptionId: u.subscriptionId ?? org.billingSubscriptionId };
  const status = u.status ? STATUS[u.status] : undefined;
  if (status) set.billingStatus = status;
  if (u.periodEnd) set.billingPeriodEnd = u.periodEnd;
  if (u.status === "trialing" && u.trialEnd) set.trialEndsAt = u.trialEnd;
  await db.update(organizations).set(set).where(eq(organizations.id, org.id));
  // The setup fee was on the first payment, so a later checkout leaves it out.
  if (status === "active" || status === "trialing") await db.update(clientAccounts).set({ setupPaidAt: new Date() }).where(and(eq(clientAccounts.clientOrgId, org.id), isNull(clientAccounts.setupPaidAt)));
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
  if (o.settings.demo) throw precondition("This is a demo business, so it can't take real card payments.");
  let acct = o.stripeAccountId;
  try {
    // An account from Stripe test mode doesn't exist with live keys (or the other way round): start a new one.
    if (acct && !(await c.getAccount(acct).then(() => true, (e) => !missing(e)))) {
      await forgetStripeAccount(o.id);
      acct = null;
    }
    if (!acct) {
      acct = await c.createAccount({ organizationId: o.id, email: o.email ?? actor.userEmail, businessName: o.name, country: o.country || "CA" });
      await withSystemTenant(actor, (tx) => tx.update(organizations).set({ stripeAccountId: acct }).where(eq(organizations.id, o.id)));
    }
    return await c.onboardingLink(acct, `${appUrl()}/settings/billing?stripe=return`, `${appUrl()}/settings/billing?stripe=refresh`);
  } catch (e) {
    // Stripe says exactly what's wrong (Connect not turned on, platform profile unfinished, ...): show it.
    const err = e as { type?: string; message?: string };
    if (typeof err?.type === "string" && err.type.startsWith("Stripe")) {
      console.error("[stripe connect]", err.message);
      throw precondition(`Stripe said: ${err.message}`);
    }
    throw e;
  }
}

/** Stripe's "No such account/customer": the id is from the other mode (test vs live) or was deleted. */
const missing = (e: unknown) => (e as { code?: string })?.code === "resource_missing" || /No such (account|customer)/i.test((e as { message?: string })?.message ?? "");

async function forgetStripeAccount(orgId: string) {
  await systemDb().update(organizations).set({ stripeAccountId: null, stripeChargesEnabled: false, stripeDetailsSubmitted: false }).where(eq(organizations.id, orgId));
}

/** Re-reads the account from Stripe (after onboarding returns), in case the webhook hasn't arrived yet. */
export async function refreshStripeAccount(actor: Actor) {
  const o = await orgFor(actor);
  if (!o.stripeAccountId || !connectProvider().isConfigured()) return null;
  let a: Awaited<ReturnType<ReturnType<typeof connectProvider>["getAccount"]>>;
  try {
    a = await connectProvider().getAccount(o.stripeAccountId);
  } catch (e) {
    if (missing(e)) await forgetStripeAccount(o.id);
    throw e;
  }
  await systemDb().update(organizations).set({ stripeChargesEnabled: a.chargesEnabled, stripeDetailsSubmitted: a.detailsSubmitted }).where(eq(organizations.id, o.id));
  return a;
}
