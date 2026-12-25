import "server-only";
import { q as qcol } from "@/server/db/qualified";
import { z } from "zod";
import { and, asc, desc, eq, ilike, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { addresses, customers, estimates, invoices, jobs, leadSources, leads, notes, servicePlans, tasks } from "@/server/db/schema";
import { badAddress } from "@/server/integrations/email/problems";
import { normalizePhone } from "@/lib/phone";
import { defineCommand, query, type CommandContext } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { boolish, displayNameOf, optEmail, optText, postalCode, province, uuidOrNull } from "../_core/schemas";
import { validateCustomFields } from "../custom-fields";
import { visibilityFilter as jobVisibility } from "../jobs";

// ---------- Schemas ----------

export const addressInput = z.object({
  label: optText(60),
  line1: z.string().trim().min(3, "Enter the street address").max(200),
  line2: optText(200),
  city: optText(80),
  province: province,
  postalCode: postalCode,
  accessNotes: optText(1000),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
});

const tagList = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .transform((v) => {
    const arr = Array.isArray(v) ? v : (v ?? "").split(",");
    return [...new Set(arr.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 30);
  });

const customerFields = {
  type: z.enum(["residential", "commercial"]).default("residential"),
  firstName: optText(80),
  lastName: optText(80),
  companyName: optText(120),
  email: optEmail,
  phone: optText(40),
  altPhone: optText(40),
  tags: tagList,
  leadSourceId: uuidOrNull,
  referredByCustomerId: uuidOrNull,
  smsOptIn: boolish.default(true),
  emailOptIn: boolish.default(true),
  marketingConsent: boolish.default(false),
  customFields: z.record(z.string(), z.unknown()).optional(),
};

const requireName = (v: { firstName: string | null; lastName: string | null; companyName: string | null }) => Boolean(v.firstName || v.lastName || v.companyName);

export const createCustomerInput = z
  .object({ ...customerFields, address: addressInput.optional().nullable(), allowDuplicate: boolish.default(false) })
  .refine(requireName, { message: "Enter a name or company", path: ["firstName"] });

export const updateCustomerInput = z.object({ id: z.uuid(), ...customerFields }).refine(requireName, { message: "Enter a name or company", path: ["firstName"] });

// ---------- Duplicate detection ----------

export type DuplicateMatch = { id: string; kind: "customer" | "lead"; name: string; email: string | null; phone: string | null; reason: string };

export async function findDuplicatesTx(tx: Tx, organizationId: string, p: { email?: string | null; phone?: string | null; excludeCustomerId?: string; excludeLeadId?: string; includeLeads?: boolean }) {
  const phone = normalizePhone(p.phone);
  const email = p.email?.toLowerCase().trim() || null;
  if (!phone && !email) return [] as DuplicateMatch[];
  const out: DuplicateMatch[] = [];
  const cMatch: SQL[] = [];
  if (phone) cMatch.push(eq(customers.phoneNormalized, phone));
  if (email) cMatch.push(eq(customers.email, email));
  const cs = await tx
    .select({ id: customers.id, name: customers.displayName, email: customers.email, phone: customers.phone, phoneNormalized: customers.phoneNormalized })
    .from(customers)
    .where(and(eq(customers.organizationId, organizationId), isNull(customers.deletedAt), isNull(customers.mergedIntoId), or(...cMatch), p.excludeCustomerId ? ne(customers.id, p.excludeCustomerId) : undefined))
    .limit(5);
  for (const c of cs) out.push({ id: c.id, kind: "customer", name: c.name, email: c.email, phone: c.phone, reason: phone && c.phoneNormalized === phone ? "Same phone number" : "Same email" });
  if (p.includeLeads) {
    const lMatch: SQL[] = [];
    if (phone) lMatch.push(eq(leads.phoneNormalized, phone));
    if (email) lMatch.push(eq(leads.email, email));
    const ls = await tx
      .select({ id: leads.id, name: leads.displayName, email: leads.email, phone: leads.phone, phoneNormalized: leads.phoneNormalized })
      .from(leads)
      .where(and(eq(leads.organizationId, organizationId), isNull(leads.deletedAt), isNull(leads.customerId), or(...lMatch), p.excludeLeadId ? ne(leads.id, p.excludeLeadId) : undefined))
      .limit(5);
    for (const l of ls) out.push({ id: l.id, kind: "lead", name: l.name, email: l.email, phone: l.phone, reason: phone && l.phoneNormalized === phone ? "Same phone number" : "Same email" });
  }
  return out;
}

export async function findDuplicates(actor: Actor, p: { email?: string | null; phone?: string | null; excludeCustomerId?: string }) {
  return query(actor, ["customers.view", "leads.view"], (tx) => findDuplicatesTx(tx, actor.organizationId, { ...p, includeLeads: true }));
}

// ---------- Commands ----------

async function insertCustomer(tx: Tx, actor: Actor, input: z.output<typeof createCustomerInput>) {
  const custom = await validateCustomFields(tx, actor.organizationId, "customer", input.customFields);
  const [row] = await tx
    .insert(customers)
    .values({
      organizationId: actor.organizationId,
      type: input.type,
      firstName: input.firstName,
      lastName: input.lastName,
      companyName: input.companyName,
      displayName: displayNameOf(input),
      email: input.email,
      phone: input.phone,
      phoneNormalized: normalizePhone(input.phone),
      altPhone: input.altPhone,
      tags: input.tags,
      leadSourceId: input.leadSourceId,
      referredByCustomerId: input.referredByCustomerId,
      smsOptIn: input.smsOptIn,
      emailOptIn: input.emailOptIn,
      marketingConsentAt: input.marketingConsent ? new Date() : null,
      marketingConsentSource: input.marketingConsent ? `Recorded by ${actor.userName}` : null,
      customFields: custom,
      createdBy: actor.userId,
    })
    .returning({ id: customers.id, displayName: customers.displayName });
  let addressId: string | null = null;
  if (input.address) {
    const [a] = await tx
      .insert(addresses)
      .values({ organizationId: actor.organizationId, customerId: row.id, ...input.address, isPrimary: true })
      .returning({ id: addresses.id });
    addressId = a.id;
  }
  return { id: row.id, displayName: row.displayName, addressId };
}

export const createCustomer = defineCommand({
  name: "customers.create",
  permission: "customers.create",
  input: createCustomerInput,
  run: async (ctx, input) => {
    if (!input.allowDuplicate) {
      const dups = await findDuplicatesTx(ctx.tx, ctx.actor.organizationId, { email: input.email, phone: input.phone });
      if (dups.length) throw conflict(`Possible duplicate of ${dups[0].name} (${dups[0].reason.toLowerCase()}). Open the existing customer or confirm to create anyway.`);
    }
    const res = await insertCustomer(ctx.tx, ctx.actor, input);
    await ctx.emit({ type: "customer.created", entityType: "customer", entityId: res.id, payload: { name: res.displayName } });
    return res;
  },
});

/** Used inside other commands (lead conversion, quote forms). */
export async function createCustomerInTx(ctx: CommandContext, raw: z.input<typeof createCustomerInput>) {
  const input = createCustomerInput.parse({ ...raw, allowDuplicate: true });
  const res = await insertCustomer(ctx.tx, ctx.actor, input);
  await ctx.emit({ type: "customer.created", entityType: "customer", entityId: res.id, payload: { name: res.displayName } });
  return res;
}

export const updateCustomer = defineCommand({
  name: "customers.update",
  permission: "customers.edit",
  input: updateCustomerInput,
  run: async ({ tx, actor, emit }, input) => {
    const [cur] = await tx.select().from(customers).where(and(eq(customers.id, input.id), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)));
    if (!cur) throw notFound("Customer");
    const custom = await validateCustomFields(tx, actor.organizationId, "customer", input.customFields ?? (cur.customFields as Record<string, unknown>));
    await tx
      .update(customers)
      .set({
        type: input.type,
        firstName: input.firstName,
        lastName: input.lastName,
        companyName: input.companyName,
        displayName: displayNameOf(input),
        email: input.email,
        phone: input.phone,
        phoneNormalized: normalizePhone(input.phone),
        altPhone: input.altPhone,
        tags: input.tags,
        leadSourceId: input.leadSourceId,
        referredByCustomerId: input.referredByCustomerId,
        smsOptIn: input.smsOptIn,
        emailOptIn: input.emailOptIn,
        marketingConsentAt: input.marketingConsent ? (cur.marketingConsentAt ?? new Date()) : null,
        marketingConsentSource: input.marketingConsent ? (cur.marketingConsentSource ?? `Recorded by ${actor.userName}`) : null,
        customFields: custom,
      })
      .where(eq(customers.id, input.id));
    await emit({ type: "customer.updated", entityType: "customer", entityId: input.id });
    return { id: input.id };
  },
});

export const setCustomerArchived = defineCommand({
  name: "customers.archive",
  permission: "customers.delete",
  input: z.object({ id: z.uuid(), archived: z.boolean() }),
  run: async ({ tx, actor, emit }, input) => {
    const res = await tx
      .update(customers)
      .set({ archivedAt: input.archived ? new Date() : null })
      .where(and(eq(customers.id, input.id), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)))
      .returning({ id: customers.id });
    if (!res.length) throw notFound("Customer");
    await emit({ type: input.archived ? "customer.archived" : "customer.unarchived", entityType: "customer", entityId: input.id });
  },
});

/**
 * Deletes a customer: they leave every list and search. Their jobs, invoices and messages are kept for the books,
 * but only once nothing is still open, so a delete can't strand a booked visit, an unpaid invoice or a live plan.
 */
export const deleteCustomer = defineCommand({
  name: "customers.delete",
  permission: "customers.delete",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [cust] = await tx.select({ id: customers.id, name: customers.displayName }).from(customers).where(and(eq(customers.id, input.id), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)));
    if (!cust) throw notFound("Customer");
    const count = async (rows: Promise<{ n: number }[]>) => (await rows)[0]?.n ?? 0;
    const openJobs = await count(tx.select({ n: sql<number>`count(*)::int` }).from(jobs).where(and(eq(jobs.customerId, cust.id), isNull(jobs.deletedAt), sql`${jobs.status} in ('scheduled','rescheduled','en_route','started')`)));
    if (openJobs) throw precondition(`${cust.name} has ${openJobs} upcoming or in-progress job${openJobs === 1 ? "" : "s"}. Cancel or finish ${openJobs === 1 ? "it" : "them"} first.`);
    const unpaid = await count(tx.select({ n: sql<number>`count(*)::int` }).from(invoices).where(and(eq(invoices.customerId, cust.id), sql`${invoices.status} in ('open','partially_paid')`)));
    if (unpaid) throw precondition(`${cust.name} has ${unpaid} unpaid invoice${unpaid === 1 ? "" : "s"}. Collect or void ${unpaid === 1 ? "it" : "them"} first.`);
    const plans = await count(tx.select({ n: sql<number>`count(*)::int` }).from(servicePlans).where(and(eq(servicePlans.customerId, cust.id), isNull(servicePlans.deletedAt), sql`${servicePlans.status} in ('active','pending_signature')`)));
    if (plans) throw precondition(`${cust.name} has a live service plan. Cancel it first.`);
    const now = new Date();
    await tx.update(customers).set({ deletedAt: now, archivedAt: now }).where(eq(customers.id, cust.id));
    await emit({ type: "customer.deleted", entityType: "customer", entityId: cust.id });
    return { id: cust.id };
  },
});

export const addAddress = defineCommand({
  name: "customers.addAddress",
  permission: "customers.edit",
  input: addressInput.extend({ customerId: z.uuid(), isPrimary: boolish.default(false) }),
  run: async ({ tx, actor }, input) => {
    const { customerId, isPrimary, ...a } = input;
    const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.organizationId, actor.organizationId)));
    if (!c) throw notFound("Customer");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(addresses).where(and(eq(addresses.customerId, customerId), isNull(addresses.deletedAt)));
    const primary = isPrimary || n === 0;
    if (primary) await tx.update(addresses).set({ isPrimary: false }).where(eq(addresses.customerId, customerId));
    const [row] = await tx.insert(addresses).values({ organizationId: actor.organizationId, customerId, ...a, isPrimary: primary }).returning({ id: addresses.id });
    return row;
  },
});

export const updateAddress = defineCommand({
  name: "customers.updateAddress",
  permission: "customers.edit",
  input: addressInput.extend({ id: z.uuid(), isPrimary: boolish.default(false) }),
  run: async ({ tx, actor }, input) => {
    const { id, isPrimary, ...a } = input;
    const [cur] = await tx.select().from(addresses).where(and(eq(addresses.id, id), eq(addresses.organizationId, actor.organizationId), isNull(addresses.deletedAt)));
    if (!cur) throw notFound("Address");
    const moved = cur.line1 !== a.line1 || cur.city !== a.city || cur.postalCode !== a.postalCode;
    if (isPrimary) await tx.update(addresses).set({ isPrimary: false }).where(eq(addresses.customerId, cur.customerId));
    await tx
      .update(addresses)
      .set({ ...a, lat: moved ? (a.lat ?? null) : (a.lat ?? cur.lat), lng: moved ? (a.lng ?? null) : (a.lng ?? cur.lng), isPrimary: isPrimary || cur.isPrimary })
      .where(eq(addresses.id, id));
  },
});

export const removeAddress = defineCommand({
  name: "customers.removeAddress",
  permission: "customers.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select().from(addresses).where(and(eq(addresses.id, input.id), eq(addresses.organizationId, actor.organizationId), isNull(addresses.deletedAt)));
    if (!cur) throw notFound("Address");
    const [{ open }] = await tx
      .select({ open: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(eq(jobs.addressId, input.id), isNull(jobs.deletedAt), sql`${jobs.status} not in ('completed','cancelled')`));
    if (open > 0) throw precondition("This address has upcoming jobs. Move or cancel them first.");
    await tx.update(addresses).set({ deletedAt: new Date(), isPrimary: false }).where(eq(addresses.id, input.id));
    if (cur.isPrimary) {
      const [next] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.customerId, cur.customerId), isNull(addresses.deletedAt))).orderBy(asc(addresses.createdAt)).limit(1);
      if (next) await tx.update(addresses).set({ isPrimary: true }).where(eq(addresses.id, next.id));
    }
  },
});

/**
 * Tables that reference customers and must be re-pointed when merging duplicates.
 * A test asserts this list covers every foreign key to customers.id.
 */
export const CUSTOMER_REFERENCES: { table: string; column: string }[] = [
  { table: "addresses", column: "customer_id" },
  { table: "estimates", column: "customer_id" },
  { table: "jobs", column: "customer_id" },
  { table: "leads", column: "customer_id" },
  { table: "invoices", column: "customer_id" },
  { table: "payments", column: "customer_id" },
  { table: "customer_payment_profiles", column: "customer_id" },
  { table: "service_plans", column: "customer_id" },
  { table: "conversations", column: "customer_id" },
  { table: "campaign_recipients", column: "customer_id" },
  { table: "canvass_pins", column: "customer_id" },
  { table: "vending_sites", column: "host_customer_id" },
  { table: "vending_machines", column: "sold_to_customer_id" },
  { table: "light_measurements", column: "customer_id" },
  { table: "customer_vehicles", column: "customer_id" },
  { table: "light_mockups", column: "customer_id" },
  { table: "light_installs", column: "customer_id" },
  { table: "snow_clients", column: "customer_id" },
  { table: "gift_certificates", column: "customer_id" },
  { table: "referral_cards", column: "owner_customer_id" },
  { table: "referral_cards", column: "used_by_customer_id" },
  { table: "review_requests", column: "customer_id" },
];

export const mergeCustomers = defineCommand({
  name: "customers.merge",
  permission: "customers.merge",
  input: z.object({ sourceId: z.uuid(), targetId: z.uuid() }).refine((v) => v.sourceId !== v.targetId, "Choose two different customers"),
  run: async ({ tx, actor, emit }, input) => {
    const rows = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt), sql`${customers.id} in (${input.sourceId}, ${input.targetId})`));
    const source = rows.find((r) => r.id === input.sourceId);
    const target = rows.find((r) => r.id === input.targetId);
    if (!source || !target) throw notFound("Customer");
    // Moved addresses must not compete with the target's primary address.
    await tx.update(addresses).set({ isPrimary: false }).where(eq(addresses.customerId, source.id));
    // One saved card per provider: keep the target's if both have one.
    await tx.execute(sql`delete from customer_payment_profiles s where s.customer_id = ${source.id} and exists (select 1 from customer_payment_profiles t where t.customer_id = ${target.id} and t.provider = s.provider)`);
    // One recipient row per campaign: if both were sent the same campaign, keep the target's.
    await tx.execute(sql`delete from campaign_recipients s where s.customer_id = ${source.id} and exists (select 1 from campaign_recipients t where t.customer_id = ${target.id} and t.campaign_id = s.campaign_id)`);
    // Referral cards: two houses that merge keep every card. The set numbers are shifted so they don't clash, and a card
    // used by both people in the same role is kept as history (a person can't have used the same role twice).
    await tx.execute(sql`update referral_cards s set slot = s.slot + coalesce((select max(t.slot) from referral_cards t where t.owner_customer_id = ${target.id}), 0) where s.owner_customer_id = ${source.id} and s.organization_id = ${actor.organizationId} and exists (select 1 from referral_cards t where t.owner_customer_id = ${target.id})`);
    await tx.execute(sql`update referral_cards s set used_as = 'merged' where s.used_by_customer_id = ${source.id} and s.organization_id = ${actor.organizationId} and s.status = 'used' and exists (select 1 from referral_cards t where t.used_by_customer_id = ${target.id} and t.used_as = s.used_as and t.status = 'used')`);
    for (const ref of CUSTOMER_REFERENCES) {
      await tx.execute(sql`update ${sql.identifier(ref.table)} set ${sql.identifier(ref.column)} = ${target.id} where ${sql.identifier(ref.column)} = ${source.id} and organization_id = ${actor.organizationId}`);
    }
    // Referrals follow the merge: people the removed customer referred now point at the one that stays.
    await tx.execute(sql`update customers set referred_by_customer_id = ${target.id} where referred_by_customer_id = ${source.id} and id <> ${target.id} and organization_id = ${actor.organizationId}`);
    await tx.execute(sql`update leads set referred_by_customer_id = ${target.id} where referred_by_customer_id = ${source.id} and organization_id = ${actor.organizationId}`);
    await tx.execute(sql`update notes set entity_id = ${target.id} where entity_type = 'customer' and entity_id = ${source.id} and organization_id = ${actor.organizationId}`);
    await tx.execute(sql`update tasks set entity_id = ${target.id} where entity_type = 'customer' and entity_id = ${source.id} and organization_id = ${actor.organizationId}`);
    await tx
      .update(customers)
      .set({
        tags: [...new Set([...target.tags, ...source.tags])],
        email: target.email ?? source.email,
        phone: target.phone ?? source.phone,
        phoneNormalized: target.phoneNormalized ?? source.phoneNormalized,
        altPhone: target.altPhone ?? source.altPhone ?? (source.phone !== target.phone ? source.phone : null),
        leadSourceId: target.leadSourceId ?? source.leadSourceId,
        heardAbout: target.heardAbout ?? source.heardAbout,
        customFields: { ...(source.customFields as object), ...(target.customFields as object) },
        cardOnFile: target.cardOnFile || source.cardOnFile,
        referredByCustomerId: (target.referredByCustomerId ?? source.referredByCustomerId) === target.id ? null : (target.referredByCustomerId ?? source.referredByCustomerId),
        referralRewardedAt: target.referralRewardedAt ?? source.referralRewardedAt,
      })
      .where(eq(customers.id, target.id));
    await tx.update(customers).set({ mergedIntoId: target.id, archivedAt: new Date(), deletedAt: new Date() }).where(eq(customers.id, source.id));
    await emit({ type: "customer.merged", entityType: "customer", entityId: target.id, payload: { sourceId: source.id, sourceName: source.displayName } });
    return { id: target.id };
  },
});

// ---------- Queries ----------

export type CustomerListFilters = { q?: string; tag?: string; status?: "active" | "archived" | "all"; sort?: "name" | "recent" | "revenue"; page?: number; pageSize?: number; sourceId?: string };

const lifetimeRevenue = sql<number>`coalesce((select sum(j.total_cents) from jobs j where j.customer_id = ${qcol(customers.id)} and j.status = 'completed' and j.deleted_at is null), 0)::bigint`;
const jobCount = sql<number>`(select count(*) from jobs j where j.customer_id = ${qcol(customers.id)} and j.deleted_at is null and j.status <> 'cancelled')::int`;
const lastService = sql<Date | null>`(select max(j.completed_at) from jobs j where j.customer_id = ${qcol(customers.id)} and j.status = 'completed' and j.deleted_at is null)`;
const nextJob = sql<Date | null>`(select min(j.starts_at) from jobs j where j.customer_id = ${qcol(customers.id)} and j.status in ('scheduled','en_route','started','rescheduled') and j.starts_at >= now() and j.deleted_at is null)`;
const primaryAddress = sql<string | null>`(select concat_ws(', ', a.line1, a.city) from addresses a where a.customer_id = ${qcol(customers.id)} and a.deleted_at is null order by a.is_primary desc, a.created_at limit 1)`;

const CUSTOMER_VIEW = ["customers.view", "customers.view_assigned"] as const;

/**
 * Who a person can see: everyone with "View all customers"; otherwise only customers with a job they're on,
 * sold or booked (the same jobs they can see).
 */
export function customerVisibility(actor: Actor): SQL | undefined {
  if (can(actor, "customers.view")) return undefined;
  if (can(actor, "customers.view_assigned"))
    return sql`exists (select 1 from jobs j where j.customer_id = ${qcol(customers.id)} and j.deleted_at is null and (
      exists (select 1 from job_assignments ja where ja.job_id = j.id and ja.user_id = ${actor.userId} and ja.active)
      or j.salesperson_id = ${actor.userId} or j.created_by = ${actor.userId}))`;
  return sql`false`;
}

export async function listCustomers(actor: Actor, f: CustomerListFilters = {}) {
  const pageSize = Math.min(f.pageSize ?? 50, 200);
  const page = Math.max(1, f.page ?? 1);
  return query(actor, [...CUSTOMER_VIEW], async (tx) => {
    const conds: (SQL | undefined)[] = [eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt), customerVisibility(actor)];
    if (f.status !== "all") conds.push(f.status === "archived" ? isNotNull(customers.archivedAt) : isNull(customers.archivedAt));
    if (f.tag) conds.push(sql`${f.tag} = any(${customers.tags})`);
    if (f.sourceId) conds.push(eq(customers.leadSourceId, f.sourceId));
    if (f.q?.trim()) {
      const q = f.q.trim();
      const digits = q.replace(/\D/g, "");
      conds.push(
        or(
          ilike(customers.displayName, `%${q}%`),
          ilike(customers.companyName, `%${q}%`),
          ilike(customers.email, `%${q}%`),
          digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined,
          sql`exists (select 1 from addresses a where a.customer_id = ${qcol(customers.id)} and a.deleted_at is null and (a.line1 ilike ${"%" + q + "%"} or a.city ilike ${"%" + q + "%"}))`,
        ),
      );
    }
    const where = and(...conds);
    const order = f.sort === "recent" ? [desc(customers.createdAt)] : f.sort === "revenue" ? [desc(lifetimeRevenue), asc(customers.displayName)] : [asc(customers.displayName)];
    const rows = await tx
      .select({
        id: customers.id,
        displayName: customers.displayName,
        companyName: customers.companyName,
        type: customers.type,
        email: customers.email,
        phone: customers.phone,
        tags: customers.tags,
        archivedAt: customers.archivedAt,
        createdAt: customers.createdAt,
        sourceName: leadSources.name,
        address: primaryAddress,
        jobCount,
        lifetimeRevenueCents: lifetimeRevenue,
        lastServiceAt: lastService,
        nextJobAt: nextJob,
      })
      .from(customers)
      .leftJoin(leadSources, eq(leadSources.id, customers.leadSourceId))
      .where(where)
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(customers).where(where);
    return { rows: rows.map((r) => ({ ...r, lifetimeRevenueCents: Number(r.lifetimeRevenueCents) })), total, page, pageSize };
  });
}

export async function listCustomerTags(actor: Actor) {
  return query(actor, [...CUSTOMER_VIEW], async (tx) => {
    const rows = await tx.execute<{ tag: string; n: number }>(
      sql`select t as tag, count(*)::int as n from customers, unnest(tags) t where organization_id = ${actor.organizationId} and deleted_at is null group by t order by n desc, t limit 100`,
    );
    return rows.map((r) => ({ tag: r.tag, count: Number(r.n) }));
  });
}

export async function getCustomerProfile(actor: Actor, id: string) {
  return query(actor, [...CUSTOMER_VIEW], async (tx) => {
    const [c] = await tx
      .select({ customer: customers, sourceName: leadSources.name })
      .from(customers)
      .leftJoin(leadSources, eq(leadSources.id, customers.leadSourceId))
      .where(and(eq(customers.id, id), eq(customers.organizationId, actor.organizationId), customerVisibility(actor)));
    if (!c) throw notFound("Customer");
    if (c.customer.mergedIntoId) return { mergedIntoId: c.customer.mergedIntoId as string } as const;
    const planRows = await tx
      .select({ id: servicePlans.id, number: servicePlans.number, name: servicePlans.name, status: servicePlans.status, endDate: servicePlans.endDate, contractValueCents: servicePlans.contractValueCents })
      .from(servicePlans)
      .where(and(eq(servicePlans.customerId, id), isNull(servicePlans.deletedAt)))
      .orderBy(desc(servicePlans.createdAt));
    const emailProblem = await badAddress(tx, actor.organizationId, c.customer.email);
    const [addr, jobRows, estRows, noteRows, taskRows, statsRow, referredBy] = await Promise.all([
      tx.select().from(addresses).where(and(eq(addresses.customerId, id), isNull(addresses.deletedAt))).orderBy(desc(addresses.isPrimary), asc(addresses.createdAt)),
      tx
        .select({ id: jobs.id, number: jobs.number, title: jobs.title, status: jobs.status, startsAt: jobs.startsAt, completedAt: jobs.completedAt, totalCents: jobs.totalCents, paymentStatus: jobs.paymentStatus })
        .from(jobs)
        // Only list jobs this person can open, so a tech or rep never follows a link to a 404.
        .where(and(eq(jobs.customerId, id), isNull(jobs.deletedAt), jobVisibility(actor)))
        .orderBy(sql`${jobs.startsAt} desc nulls first`)
        .limit(100),
      tx
        .select({ id: estimates.id, number: estimates.number, title: estimates.title, status: estimates.status, totalCents: estimates.totalCents, createdAt: estimates.createdAt })
        .from(estimates)
        .where(and(eq(estimates.customerId, id), isNull(estimates.deletedAt)))
        .orderBy(desc(estimates.createdAt))
        .limit(100),
      tx.select().from(notes).where(and(eq(notes.entityType, "customer"), eq(notes.entityId, id), isNull(notes.deletedAt))).orderBy(desc(notes.pinned), desc(notes.createdAt)),
      tx.select().from(tasks).where(and(eq(tasks.entityType, "customer"), eq(tasks.entityId, id), isNull(tasks.deletedAt))).orderBy(asc(tasks.completedAt), asc(tasks.dueAt)),
      tx
        .select({
          completedRevenue: sql<number>`coalesce(sum(case when status = 'completed' then total_cents end), 0)::bigint`,
          completedJobs: sql<number>`count(*) filter (where status = 'completed')::int`,
          upcomingJobs: sql<number>`count(*) filter (where status in ('scheduled','en_route','started','rescheduled'))::int`,
          firstJob: sql<Date | null>`min(completed_at)`,
          lastJob: sql<Date | null>`max(completed_at)`,
        })
        .from(jobs)
        .where(and(eq(jobs.customerId, id), isNull(jobs.deletedAt))),
      c.customer.referredByCustomerId
        ? tx.select({ id: customers.id, name: customers.displayName }).from(customers).where(eq(customers.id, c.customer.referredByCustomerId))
        : Promise.resolve([]),
    ]);
    return {
      mergedIntoId: null,
      customer: c.customer,
      emailProblem,
      sourceName: c.sourceName,
      referredBy: referredBy[0] ?? null,
      addresses: addr,
      plans: planRows,
      jobs: jobRows,
      estimates: estRows,
      notes: noteRows,
      tasks: taskRows,
      stats: {
        completedRevenueCents: Number(statsRow[0].completedRevenue),
        completedJobs: statsRow[0].completedJobs,
        upcomingJobs: statsRow[0].upcomingJobs,
        ...(await tx
          .execute<{ outstanding: number; paid: number; last_payment: string | null }>(
            sql`select coalesce(sum(total_cents - amount_paid_cents) filter (where status in ('open','partially_paid')),0)::bigint as outstanding,
                       coalesce(sum(amount_paid_cents),0)::bigint as paid,
                       (select max(received_at)::text from payments p where p.customer_id = ${id} and p.status = 'succeeded') as last_payment
                from invoices where customer_id = ${id}`,
          )
          .then(([r]) => ({ outstandingCents: Number(r.outstanding), paidCents: Number(r.paid), lastPaymentAt: r.last_payment }))),
        firstJobAt: statsRow[0].firstJob,
        lastJobAt: statsRow[0].lastJob,
      },
    } as const;
  });
}

export async function customerOptions(actor: Actor, q: string) {
  return query(actor, [...CUSTOMER_VIEW], async (tx) => {
    const term = q.trim();
    const digits = term.replace(/\D/g, "");
    const rows = await tx
      .select({ id: customers.id, name: customers.displayName, email: customers.email, phone: customers.phone, address: primaryAddress })
      .from(customers)
      .where(
        and(
          eq(customers.organizationId, actor.organizationId),
          isNull(customers.deletedAt),
          isNull(customers.archivedAt),
          customerVisibility(actor),
          term ? or(ilike(customers.displayName, `%${term}%`), ilike(customers.email, `%${term}%`), digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined) : undefined,
        ),
      )
      .orderBy(asc(customers.displayName))
      .limit(20);
    return rows;
  });
}

export async function customerAddresses(actor: Actor, customerId: string) {
  return query(actor, [...CUSTOMER_VIEW], (tx) =>
    tx.select().from(addresses).where(and(eq(addresses.customerId, customerId), eq(addresses.organizationId, actor.organizationId), isNull(addresses.deletedAt))).orderBy(desc(addresses.isPrimary)),
  );
}

export function assertValidCustomerInput(v: unknown) {
  const r = createCustomerInput.safeParse(v);
  if (!r.success) throw invalid("Please check the highlighted fields.");
  return r.data;
}
