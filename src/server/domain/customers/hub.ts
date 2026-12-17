import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { systemDb } from "@/server/db/client";
import { customers, estimates, giftCertificateUses, giftCertificates, invoices, jobs, organizations, servicePlans } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { defineCommand } from "../_core/command";
import { notFound } from "../_core/errors";
import { appUrl } from "@/lib/app-url";
import { referralCardFor } from "../referrals";
import { cardsForPortal } from "../referrals/cards";
import { remainingCents } from "@/lib/gift-certificates";
import { certificateView, loadOrg } from "../gift-certificates/view";

/**
 * The client hub: one private link per customer showing their quotes, invoices, plans and upcoming visits, each
 * opening the page they already use to accept, pay or sign. Nothing here is new access: it only lists links the
 * customer was (or would be) sent anyway.
 */

export function customerHubUrl(token: string) {
  return `${appUrl()}/p/hub/${token}`;
}

/** Returns the hub link, making the token the first time. */
export const customerHubLink = defineCommand({
  name: "customers.hubLink",
  permission: "customers.view",
  input: z.object({ customerId: z.uuid(), reset: z.boolean().optional() }),
  run: async ({ tx, actor }, v) => {
    const [c] = await tx.select({ id: customers.id, token: customers.portalToken }).from(customers).where(and(eq(customers.id, v.customerId), eq(customers.organizationId, actor.organizationId)));
    if (!c) throw notFound("Customer");
    let token = c.token;
    if (!token || v.reset) {
      token = generateToken(24);
      await tx.update(customers).set({ portalToken: token }).where(eq(customers.id, c.id));
    }
    return { url: customerHubUrl(token) };
  },
});

export async function getCustomerHub(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const db = systemDb();
  const [c] = await db.select().from(customers).where(and(eq(customers.portalToken, token), isNull(customers.deletedAt)));
  if (!c) return null;
  const [org] = await db
    .select({ name: organizations.name, slug: organizations.slug, phone: organizations.phone, email: organizations.email, logoUrl: organizations.logoUrl, timezone: organizations.timezone })
    .from(organizations)
    .where(eq(organizations.id, c.organizationId));
  const mine = (orgCol: AnyPgColumn, custCol: AnyPgColumn) => and(eq(orgCol, c.organizationId), eq(custCol, c.id));
  const [quotes, bills, plans, visits] = await Promise.all([
    db
      .select({ number: estimates.number, status: estimates.status, totalCents: estimates.totalCents, token: estimates.publicToken, sentAt: estimates.sentAt, createdAt: estimates.createdAt })
      .from(estimates)
      .where(and(mine(estimates.organizationId, estimates.customerId), notInArray(estimates.status, ["draft"]), isNull(estimates.deletedAt)))
      .orderBy(desc(estimates.createdAt))
      .limit(20),
    db
      .select({ number: invoices.number, status: invoices.status, totalCents: invoices.totalCents, paidCents: invoices.amountPaidCents, dueDate: invoices.dueDate, token: invoices.publicToken, createdAt: invoices.createdAt })
      .from(invoices)
      .where(and(mine(invoices.organizationId, invoices.customerId), inArray(invoices.status, ["open", "partially_paid", "paid"])))
      .orderBy(desc(invoices.createdAt))
      .limit(30),
    db
      .select({ number: servicePlans.number, name: servicePlans.name, status: servicePlans.status, token: servicePlans.publicToken })
      .from(servicePlans)
      .where(and(mine(servicePlans.organizationId, servicePlans.customerId), inArray(servicePlans.status, ["pending_signature", "active", "renewed"])))
      .orderBy(desc(servicePlans.createdAt)),
    db
      .select({ number: jobs.number, title: jobs.title, startsAt: jobs.startsAt, status: jobs.status })
      .from(jobs)
      .where(and(mine(jobs.organizationId, jobs.customerId), inArray(jobs.status, ["scheduled", "en_route", "rescheduled"]), gte(jobs.startsAt, new Date()), isNull(jobs.deletedAt)))
      .orderBy(asc(jobs.startsAt))
      .limit(10),
  ]);
  // Settings hold secrets, so they are read here and never returned with the page's data.
  const [cfg] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, c.organizationId));
  const referral = org ? await referralCardFor(c.id, cfg?.settings) : null;
  const gifts = org ? await giftsFor(c) : [];
  const referralCards = org ? await cardsForPortal(c.id) : null;
  return { org, referral, referralCards, gifts, customer: { name: c.displayName, firstName: c.firstName ?? c.displayName.split(" ")[0] }, quotes, bills, plans, visits };
}

/**
 * The customer's gift certificates: ones linked to them, plus ones bought by or sent to their email. Each comes with
 * the card artwork (showing the balance now) and what's been taken off it. Cancelled and unpaid ones are left out.
 */
async function giftsFor(c: typeof customers.$inferSelect) {
  const db = systemDb();
  const email = c.email?.trim().toLowerCase();
  const mine = or(eq(giftCertificates.customerId, c.id), email ? sql`lower(${giftCertificates.purchaserEmail}) = ${email}` : undefined, email ? sql`lower(${giftCertificates.recipientEmail}) = ${email}` : undefined);
  const rows = await db
    .select()
    .from(giftCertificates)
    .where(and(eq(giftCertificates.organizationId, c.organizationId), inArray(giftCertificates.status, ["active", "used"]), mine))
    .orderBy(desc(giftCertificates.createdAt))
    .limit(10);
  if (!rows.length) return [];
  const org = await loadOrg(c.organizationId);
  if (!org) return [];
  const uses = await db
    .select({ certificateId: giftCertificateUses.certificateId, amountCents: giftCertificateUses.amountCents, createdAt: giftCertificateUses.createdAt, invoiceNumber: invoices.number })
    .from(giftCertificateUses)
    .leftJoin(invoices, eq(invoices.id, giftCertificateUses.invoiceId))
    .where(inArray(giftCertificateUses.certificateId, rows.map((r) => r.id)))
    .orderBy(desc(giftCertificateUses.createdAt));
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      code: r.code,
      token: r.token,
      status: r.status,
      currency: r.currency,
      valueCents: r.valueCents ?? 0,
      remainingCents: remainingCents(r),
      uses: uses.filter((u) => u.certificateId === r.id).map((u) => ({ amountCents: u.amountCents, at: u.createdAt, invoiceNumber: u.invoiceNumber })),
      view: await certificateView(org, r, { absoluteLogo: false }),
    })),
  );
}
