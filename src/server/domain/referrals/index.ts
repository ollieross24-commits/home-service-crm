import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, leads, leadStages, organizations, type OrgSettings } from "@/server/db/schema";
import { q as qcol } from "@/server/db/qualified";
import { appUrl } from "@/lib/app-url";
import { normalizePhone } from "@/lib/phone";
import { defineCommand, query } from "../_core/command";
import { notFound } from "../_core/errors";
import type { Actor } from "../_core/actor";

/**
 * "Refer a neighbour": a customer shares a personal link (their hub shows it once the owner turns referrals on), the
 * person who uses it lands on the business's quote form, and the lead is credited to the customer. Squall never
 * messages the referrer: the owner sees who referred whom on the Referrals page and marks the thank-you as given.
 */

// No 0/O/1/I/L: a code can be read out loud or typed from a text.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const REFERRAL_CODE_RE = /^[A-HJKMNP-Z2-9]{10}$/;

function makeCode() {
  let s = "";
  for (let i = 0; i < 10; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export function referralUrl(code: string) {
  return `${appUrl()}/refer/${code}`;
}

export function referralsOn(settings: OrgSettings | null | undefined) {
  return settings?.referrals?.enabled === true;
}

/**
 * The customer's code, made the first time. One statement keeps it race-safe: two page loads at once end up with the
 * same code, and an unlucky clash with another customer's code just tries a new one.
 */
export async function ensureReferralCode(customerId: string): Promise<string | null> {
  const db = systemDb();
  for (let i = 0; i < 5; i++) {
    try {
      // Only a customer with no code is written to, so opening the page again never touches the row.
      const made = await db
        .update(customers)
        .set({ referralCode: makeCode() })
        .where(and(eq(customers.id, customerId), isNull(customers.deletedAt), isNull(customers.referralCode)))
        .returning({ code: customers.referralCode });
      if (made[0]?.code) return made[0].code;
      const [row] = await db.select({ code: customers.referralCode }).from(customers).where(and(eq(customers.id, customerId), isNull(customers.deletedAt)));
      return row?.code ?? null;
    } catch (e) {
      if (i === 4 || !String((e as { message?: string; cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message).includes("customers_referral_code_uq")) throw e;
    }
  }
  return null;
}

/** What the customer's hub shows: their link and the thank-you, or nothing when the owner hasn't turned referrals on. */
export async function referralCardFor(customerId: string, settings: OrgSettings | null | undefined) {
  if (!referralsOn(settings)) return null;
  const code = await ensureReferralCode(customerId);
  if (!code) return null;
  return { url: referralUrl(code), reward: settings?.referrals?.reward?.trim() || null };
}

/**
 * The customer a code belongs to, only inside the business the link was used for. A code from another business, a
 * deleted customer or one that doesn't exist all read as "no referrer". A merged customer's old link follows the merge.
 */
export async function resolveReferrer(organizationId: string, code: string | undefined | null) {
  if (!code || !REFERRAL_CODE_RE.test(code)) return null;
  const db = systemDb();
  const [c] = await db
    .select({ id: customers.id, name: customers.displayName, phoneNormalized: customers.phoneNormalized, email: customers.email, orgId: customers.organizationId, deletedAt: customers.deletedAt, mergedIntoId: customers.mergedIntoId })
    .from(customers)
    .where(eq(customers.referralCode, code));
  if (!c || c.orgId !== organizationId) return null;
  if (!c.deletedAt) return { id: c.id, name: c.name, phoneNormalized: c.phoneNormalized, email: c.email };
  if (!c.mergedIntoId) return null;
  const [t] = await db
    .select({ id: customers.id, name: customers.displayName, phoneNormalized: customers.phoneNormalized, email: customers.email })
    .from(customers)
    .where(and(eq(customers.id, c.mergedIntoId), eq(customers.organizationId, organizationId), isNull(customers.deletedAt)));
  return t ?? null;
}

/** Where a /refer/<code> link goes: the business's quote form, carrying the code. */
export async function referralLanding(code: string) {
  if (!REFERRAL_CODE_RE.test(code)) return null;
  const [row] = await systemDb()
    .select({ slug: organizations.slug })
    .from(customers)
    .innerJoin(organizations, eq(organizations.id, customers.organizationId))
    .where(and(eq(customers.referralCode, code), isNull(organizations.deletedAt)));
  return row ? `/q/${row.slug}?ref=${code}` : null;
}

/** True when the new person is the referrer themselves (same phone or email): the lead is kept, with no credit. */
export function isSelfReferral(referrer: { phoneNormalized: string | null; email: string | null }, who: { phone?: string | null; email?: string | null }) {
  const p = normalizePhone(who.phone ?? null);
  const e = who.email?.trim().toLowerCase();
  return Boolean((p && referrer.phoneNormalized && p === referrer.phoneNormalized) || (e && referrer.email && e === referrer.email.trim().toLowerCase()));
}

// ---------- Commands ----------

export const setReferralSettings = defineCommand({
  name: "referrals.settings",
  permission: "settings.manage",
  input: z.object({ enabled: z.coerce.boolean(), reward: z.string().trim().max(120).optional() }),
  run: async ({ tx, actor }, v) => {
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const settings: OrgSettings = { ...(cur?.settings ?? {}) };
    settings.referrals = { enabled: v.enabled, ...(v.reward ? { reward: v.reward } : {}), ...(settings.referrals?.cards ? { cards: settings.referrals.cards } : {}) };
    await tx.update(organizations).set({ settings }).where(eq(organizations.id, actor.organizationId));
  },
});

/** The owner says the thank-you for referring this customer has been given (or takes it back). Nothing is sent. */
export const markReferralRewarded = defineCommand({
  name: "referrals.markRewarded",
  permission: "customers.edit",
  input: z.object({ customerId: z.uuid(), rewarded: z.coerce.boolean() }),
  run: async ({ tx, actor, emit }, v) => {
    const rows = await tx
      .update(customers)
      .set({ referralRewardedAt: v.rewarded ? new Date() : null })
      .where(and(eq(customers.id, v.customerId), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt), sql`${customers.referredByCustomerId} is not null`))
      .returning({ id: customers.id });
    if (!rows.length) throw notFound("Referral");
    await emit({ type: "customer.referral_rewarded", entityType: "customer", entityId: v.customerId, payload: { rewarded: v.rewarded } });
    return {};
  },
});

// ---------- Report ----------

export type ReferrerRow = {
  id: string;
  name: string;
  /** People who used the link and haven't become customers yet. */
  waiting: { leadId: string; name: string; at: Date }[];
  /** Customers they referred. won = the customer has had a finished job; owed = won and no thank-you marked yet. */
  customers: { id: string; name: string; at: Date; won: boolean; rewardedAt: Date | null }[];
};

export async function referralReport(actor: Actor) {
  return query(actor, "customers.view", async (tx) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const referred = await tx
      .select({
        id: customers.id,
        name: customers.displayName,
        at: customers.createdAt,
        rewardedAt: customers.referralRewardedAt,
        referrerId: customers.referredByCustomerId,
        referrerName: sql<string>`(select r.display_name from customers r where r.id = ${qcol(customers.referredByCustomerId)})`,
        won: sql<boolean>`exists (select 1 from jobs j where j.customer_id = ${qcol(customers.id)} and j.status = 'completed' and j.deleted_at is null)`,
      })
      .from(customers)
      .where(and(eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt), sql`${customers.referredByCustomerId} is not null`))
      .orderBy(desc(customers.createdAt));
    const waiting = await tx
      .select({
        leadId: leads.id,
        name: leads.displayName,
        at: leads.createdAt,
        referrerId: leads.referredByCustomerId,
        referrerName: sql<string>`(select r.display_name from customers r where r.id = ${qcol(leads.referredByCustomerId)})`,
      })
      .from(leads)
      .innerJoin(leadStages, eq(leadStages.id, leads.stageId))
      .where(and(eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt), isNull(leads.customerId), eq(leadStages.kind, "open"), sql`${leads.referredByCustomerId} is not null`))
      .orderBy(desc(leads.createdAt));
    const byId = new Map<string, ReferrerRow>();
    const row = (id: string, name: string | null) => {
      let r = byId.get(id);
      if (!r) byId.set(id, (r = { id, name: name ?? "Customer", waiting: [], customers: [] }));
      return r;
    };
    for (const c of referred) row(c.referrerId!, c.referrerName).customers.push({ id: c.id, name: c.name, at: c.at, won: c.won, rewardedAt: c.rewardedAt });
    for (const l of waiting) row(l.referrerId!, l.referrerName).waiting.push({ leadId: l.leadId, name: l.name, at: l.at });
    const referrers = [...byId.values()].sort((a, b) => b.customers.length + b.waiting.length - (a.customers.length + a.waiting.length) || a.name.localeCompare(b.name));
    const owed = referred.filter((c) => c.won && !c.rewardedAt).length;
    return {
      enabled: referralsOn(org?.settings),
      reward: org?.settings?.referrals?.reward ?? "",
      referrers,
      totals: { referrers: referrers.length, customers: referred.length, won: referred.filter((c) => c.won).length, owed, waiting: waiting.length },
    };
  });
}
