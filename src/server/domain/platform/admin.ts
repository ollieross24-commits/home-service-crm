import "server-only";
import { z } from "zod";
import { and, count, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { aiAccess, customers, jobs, memberships, organizations, platformAudit, platformStaff, roles, session, user, PLATFORM_ROLES, type PlatformRole } from "@/server/db/schema";
import { billingProvider, billingReady } from "@/server/integrations/billing";
import { planFor } from "@/lib/squall-plans";
import type { Actor } from "../_core/actor";

/** Staff pages only need to know who is signed in, not which business they have open. */
type Who = Pick<Actor, "userId">;
import { conflict, forbidden, invalid, notFound, precondition } from "../_core/errors";
import { clientPlanOf } from "../clients/plan";
import { requireStaff, roleAtLeast } from ".";
import { currentMrr } from "./revenue";

/**
 * Squall's admin console: every business and person on the platform, and what staff can do about them.
 * Every change is written to platform_audit with who did it.
 */

type Staff = { userId: string; role: PlatformRole };

async function log(staff: Staff, action: string, targetType: "business" | "person" | "staff", targetId: string, targetName: string | null, detail: Record<string, unknown> = {}) {
  await systemDb().insert(platformAudit).values({ actorUserId: staff.userId, action, targetType, targetId, targetName, detail });
}

async function orgOrThrow(id: string) {
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, id));
  if (!o) throw notFound("Business");
  return o;
}

const parse = <T extends z.ZodType>(schema: T, raw: unknown): z.output<T> => {
  const r = schema.safeParse(raw);
  if (!r.success) throw invalid(r.error.issues[0]?.message ?? "Check the details and try again.");
  return r.data;
};

// ---------- Overview ----------

export async function platformOverview(actor: Who) {
  await requireStaff(actor);
  const db = systemDb();
  const real = sql`coalesce(${organizations.settings}->>'demo', 'false') <> 'true'`;
  const byStatus = await db.select({ status: organizations.billingStatus, n: count() }).from(organizations).where(and(real, isNull(organizations.deletedAt))).groupBy(organizations.billingStatus);
  const [{ signups }] = await db.select({ signups: count() }).from(organizations).where(and(real, sql`${organizations.createdAt} > now() - interval '30 days'`));
  const [{ people }] = await db.select({ people: count() }).from(user);
  const [{ banned }] = await db.select({ banned: count() }).from(user).where(isNotNull(user.bannedAt));
  const [{ suspended }] = await db.select({ suspended: count() }).from(organizations).where(isNotNull(organizations.suspendedAt));
  const { mrrCents } = await currentMrr();
  const counts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])) as Record<string, number>;
  return {
    businesses: Object.values(counts).reduce((a, b) => a + b, 0),
    counts,
    signups: Number(signups),
    people: Number(people),
    banned: Number(banned),
    suspended: Number(suspended),
    mrrCents,
    billingOn: await billingReady(),
  };
}

// ---------- Businesses ----------

export const BUSINESS_FILTERS = ["all", "trialing", "active", "past_due", "canceled", "comped", "exempt", "suspended", "demo"] as const;
export type BusinessFilter = (typeof BUSINESS_FILTERS)[number];

export async function listBusinesses(actor: Who, opts: { q?: string; filter?: BusinessFilter; limit?: number } = {}) {
  await requireStaff(actor);
  const q = opts.q?.trim();
  const f = opts.filter ?? "all";
  const isDemo = sql`coalesce(${organizations.settings}->>'demo', 'false') = 'true'`;
  const where = and(
    isNull(organizations.deletedAt),
    f === "demo" ? isDemo : sql`not (${isDemo})`,
    f === "suspended" ? isNotNull(organizations.suspendedAt) : undefined,
    f !== "all" && f !== "demo" && f !== "suspended" ? eq(organizations.billingStatus, f) : undefined,
    q
      ? or(
          ilike(organizations.name, `%${q}%`),
          ilike(organizations.email, `%${q}%`),
          ilike(organizations.phone, `%${q}%`),
          sql`exists (select 1 from memberships m join "user" u on u.id = m.user_id where m.organization_id = "organizations"."id" and (u.email ilike ${`%${q}%`} or u.name ilike ${`%${q}%`}))`,
        )
      : undefined,
  );
  return systemDb()
    .select({
      id: organizations.id,
      name: organizations.name,
      email: organizations.email,
      industries: organizations.industries,
      status: organizations.billingStatus,
      trialEndsAt: organizations.trialEndsAt,
      suspendedAt: organizations.suspendedAt,
      discountPercent: organizations.discountPercent,
      createdAt: organizations.createdAt,
      people: sql<number>`(select count(*) from memberships m where m.organization_id = "organizations"."id" and m.status = 'active')::int`,
      owner: sql<string | null>`(select u.name || ' · ' || u.email from memberships m join roles r on r.id = m.role_id and r.key = 'owner' join "user" u on u.id = m.user_id where m.organization_id = "organizations"."id" order by m.created_at limit 1)`,
    })
    .from(organizations)
    .where(where)
    .orderBy(desc(organizations.createdAt))
    .limit(opts.limit ?? 200);
}

export async function getBusiness(actor: Who, id: string) {
  await requireStaff(actor);
  const db = systemDb();
  const o = await orgOrThrow(id);
  const [members, [{ c }], [{ j }], history] = await Promise.all([
    db
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        role: roles.name,
        roleKey: roles.key,
        status: memberships.status,
        bannedAt: user.bannedAt,
        lastSeen: sql<Date | null>`(select max(s.updated_at) from session s where s.user_id = "user"."id")`,
      })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(eq(memberships.organizationId, id))
      .orderBy(memberships.createdAt),
    db.select({ c: count() }).from(customers).where(eq(customers.organizationId, id)),
    db.select({ j: count() }).from(jobs).where(eq(jobs.organizationId, id)),
    auditFor("business", id),
  ]);
  const active = members.filter((m) => m.status === "active").length;
  const client = await clientPlanOf(id);
  return { org: o, members, customers: Number(c), jobs: Number(j), plan: client ? { name: client.name, cents: client.cents } : planFor(o.industries, active, o.settings?.plan), history };
}

const businessEdit = z.object({
  name: z.string().trim().min(1, "Give the business a name").max(120),
  email: z.union([z.email("Enter a valid email"), z.literal("")]).optional(),
  phone: z.string().trim().max(40).optional(),
  adminNote: z.string().trim().max(4000).optional(),
});

export async function updateBusiness(actor: Who, id: string, raw: unknown) {
  const staff = await requireStaff(actor, "support");
  const input = parse(businessEdit, raw);
  const o = await orgOrThrow(id);
  const set = { name: input.name, email: input.email || null, phone: input.phone || null, adminNote: input.adminNote || null };
  await systemDb().update(organizations).set(set).where(eq(organizations.id, id));
  const changed = Object.fromEntries(Object.entries(set).filter(([k, v]) => (o as Record<string, unknown>)[k] !== v).map(([k, v]) => [k, { from: (o as Record<string, unknown>)[k] ?? null, to: v }]));
  if (Object.keys(changed).length) await log(staff, "business.edit", "business", id, input.name, changed);
}

/** Adds days to a trial (or starts a fresh one for a business whose trial ended or was cancelled). */
export async function extendTrial(actor: Who, id: string, days: number) {
  const staff = await requireStaff(actor, "support");
  if (!Number.isInteger(days) || days < 1 || days > 365) throw invalid("Choose between 1 and 365 days.");
  const o = await orgOrThrow(id);
  if (o.billingStatus === "active" || o.billingStatus === "past_due") throw precondition("This business already pays. Give a discount instead.");
  if (o.billingStatus === "exempt" || o.billingStatus === "comped") throw precondition("This business is already free.");
  const from = o.trialEndsAt && o.trialEndsAt > new Date() ? o.trialEndsAt : new Date();
  const trialEndsAt = new Date(from.getTime() + days * 86400_000);
  await systemDb().update(organizations).set({ billingStatus: "trialing", trialEndsAt }).where(eq(organizations.id, id));
  await log(staff, "business.extend_trial", "business", id, o.name, { days, trialEndsAt: trialEndsAt.toISOString() });
  return trialEndsAt;
}

/** Makes a business free for good, or puts it back on a trial of the given length. */
export async function setComped(actor: Who, id: string, comped: boolean, trialDays = 14) {
  const staff = await requireStaff(actor, "admin");
  const o = await orgOrThrow(id);
  if (o.billingStatus === "exempt") throw precondition("This is the platform owner's own business.");
  if (comped) {
    if (o.billingSubscriptionId && (o.billingStatus === "active" || o.billingStatus === "past_due")) throw precondition("Cancel their subscription in Stripe first, so they stop being charged.");
    await systemDb().update(organizations).set({ billingStatus: "comped", trialEndsAt: null }).where(eq(organizations.id, id));
  } else {
    if (o.billingStatus !== "comped") return;
    await systemDb().update(organizations).set({ billingStatus: "trialing", trialEndsAt: new Date(Date.now() + trialDays * 86400_000) }).where(eq(organizations.id, id));
  }
  await log(staff, comped ? "business.comp" : "business.uncomp", "business", id, o.name, comped ? {} : { trialDays });
}

const discountInput = z.object({
  percent: z.coerce.number().int().min(1, "At least 1%").max(100, "At most 100%"),
  months: z.union([z.coerce.number().int().min(1).max(60), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  note: z.string().trim().max(200).optional(),
});

/** Percent off the subscription. It goes on their Stripe subscription now, or on their checkout when they subscribe. */
export async function setDiscount(actor: Who, id: string, raw: unknown) {
  const staff = await requireStaff(actor, "admin");
  const input = parse(discountInput, raw);
  const o = await orgOrThrow(id);
  if (o.billingStatus === "exempt" || o.billingStatus === "comped") throw precondition("This business is already free.");
  let couponId: string | null = null;
  const p = billingProvider();
  if ((await billingReady()) && p.setDiscount) {
    couponId = await p.setDiscount({ subscriptionId: o.billingSubscriptionId, percent: input.percent, months: input.months, label: `${input.percent}% off for ${o.name}` });
  }
  const discountUntil = input.months ? new Date(Date.now() + input.months * 30.44 * 86400_000) : null;
  await systemDb().update(organizations).set({ discountPercent: input.percent, discountUntil, discountNote: input.note || null, billingCouponId: couponId }).where(eq(organizations.id, id));
  await log(staff, "business.discount", "business", id, o.name, { percent: input.percent, months: input.months, note: input.note ?? null, stripe: Boolean(couponId) });
}

export async function removeDiscount(actor: Who, id: string) {
  const staff = await requireStaff(actor, "admin");
  const o = await orgOrThrow(id);
  if (!o.discountPercent) return;
  const p = billingProvider();
  if ((await billingReady()) && p.setDiscount && o.billingSubscriptionId) await p.setDiscount({ subscriptionId: o.billingSubscriptionId, percent: null, months: null, label: "" });
  await systemDb().update(organizations).set({ discountPercent: null, discountUntil: null, discountNote: null, billingCouponId: null }).where(eq(organizations.id, id));
  await log(staff, "business.discount_removed", "business", id, o.name, { percent: o.discountPercent });
}

/** Suspended businesses can sign in and look, but can't change anything until it's lifted. */
export async function setSuspended(actor: Who, id: string, suspend: boolean, reason?: string) {
  const staff = await requireStaff(actor, "admin");
  const o = await orgOrThrow(id);
  if (o.billingStatus === "exempt") throw precondition("The platform owner's own business can't be suspended.");
  const why = reason?.trim().slice(0, 300) || null;
  if (suspend && !why) throw invalid("Say why, so the business knows what to fix.");
  await systemDb()
    .update(organizations)
    .set(suspend ? { suspendedAt: new Date(), suspendedReason: why } : { suspendedAt: null, suspendedReason: null })
    .where(eq(organizations.id, id));
  await log(staff, suspend ? "business.suspend" : "business.unsuspend", "business", id, o.name, suspend ? { reason: why } : {});
}

// ---------- People ----------

export async function listPeople(actor: Who, opts: { q?: string; banned?: boolean; limit?: number } = {}) {
  await requireStaff(actor);
  const q = opts.q?.trim();
  return systemDb()
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      bannedAt: user.bannedAt,
      createdAt: user.createdAt,
      staffRole: platformStaff.role,
      businesses: sql<string | null>`(select string_agg(o.name, ', ' order by m.created_at) from memberships m join organizations o on o.id = m.organization_id where m.user_id = "user"."id" and m.status = 'active')`,
      lastSeen: sql<Date | null>`(select max(s.updated_at) from session s where s.user_id = "user"."id")`,
    })
    .from(user)
    .leftJoin(platformStaff, eq(platformStaff.userId, user.id))
    .where(and(q ? or(ilike(user.name, `%${q}%`), ilike(user.email, `%${q}%`)) : undefined, opts.banned ? isNotNull(user.bannedAt) : undefined))
    .orderBy(desc(user.createdAt))
    .limit(opts.limit ?? 200);
}

export async function getPerson(actor: Who, id: string) {
  await requireStaff(actor);
  const db = systemDb();
  const [u] = await db.select({ id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, bannedAt: user.bannedAt, banReason: user.banReason, createdAt: user.createdAt, staffRole: platformStaff.role, aiSince: aiAccess.createdAt }).from(user).leftJoin(platformStaff, eq(platformStaff.userId, user.id)).leftJoin(aiAccess, eq(aiAccess.userId, user.id)).where(eq(user.id, id));
  if (!u) throw notFound("Person");
  const [businesses, sessions, history] = await Promise.all([
    db
      .select({ id: organizations.id, name: organizations.name, role: roles.name, status: memberships.status, billingStatus: organizations.billingStatus })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(eq(memberships.userId, id))
      .orderBy(memberships.createdAt),
    db.select({ updatedAt: session.updatedAt, userAgent: session.userAgent }).from(session).where(eq(session.userId, id)).orderBy(desc(session.updatedAt)).limit(5),
    auditFor("person", id),
  ]);
  return { user: u, businesses, sessions, history };
}

export async function updatePerson(actor: Who, id: string, raw: unknown) {
  const staff = await requireStaff(actor, "support");
  const input = parse(z.object({ name: z.string().trim().min(1, "Enter a name").max(120) }), raw);
  const [u] = await systemDb().select({ name: user.name }).from(user).where(eq(user.id, id));
  if (!u) throw notFound("Person");
  await systemDb().update(user).set({ name: input.name, updatedAt: new Date() }).where(eq(user.id, id));
  await log(staff, "person.edit", "person", id, input.name, { name: { from: u.name, to: input.name } });
}

/** A banned person is signed out everywhere and can't sign back in. Staff can't be banned; remove them first. */
export async function setBanned(actor: Who, id: string, ban: boolean, reason?: string) {
  const staff = await requireStaff(actor, "admin");
  if (id === staff.userId) throw forbidden("You can't ban yourself.");
  const [u] = await systemDb().select({ name: user.name, email: user.email, staffRole: platformStaff.role, aiSince: aiAccess.createdAt }).from(user).leftJoin(platformStaff, eq(platformStaff.userId, user.id)).leftJoin(aiAccess, eq(aiAccess.userId, user.id)).where(eq(user.id, id));
  if (!u) throw notFound("Person");
  if (ban && u.staffRole) throw precondition("Remove them from Squall staff before banning them.");
  const why = reason?.trim().slice(0, 300) || null;
  if (ban && !why) throw invalid("Say why they're banned.");
  await systemDb().transaction(async (tx) => {
    await tx.update(user).set(ban ? { bannedAt: new Date(), banReason: why } : { bannedAt: null, banReason: null }).where(eq(user.id, id));
    if (ban) await tx.delete(session).where(eq(session.userId, id));
  });
  await log(staff, ban ? "person.ban" : "person.unban", "person", id, `${u.name} · ${u.email}`, ban ? { reason: why } : {});
}

/** Signs someone out on every device (a lost phone, a shared password). */
export async function signOutEverywhere(actor: Who, id: string) {
  const staff = await requireStaff(actor, "support");
  const [u] = await systemDb().select({ name: user.name, email: user.email }).from(user).where(eq(user.id, id));
  if (!u) throw notFound("Person");
  const gone = await systemDb().delete(session).where(eq(session.userId, id)).returning({ id: session.id });
  await log(staff, "person.sign_out", "person", id, `${u.name} · ${u.email}`, { sessions: gone.length });
  return gone.length;
}

// ---------- Staff ----------

export async function listStaff(actor: Who) {
  await requireStaff(actor);
  return systemDb()
    .select({ userId: platformStaff.userId, role: platformStaff.role, name: user.name, email: user.email, createdAt: platformStaff.createdAt })
    .from(platformStaff)
    .innerJoin(user, eq(user.id, platformStaff.userId))
    .orderBy(platformStaff.createdAt);
}

const roleInput = z.enum(PLATFORM_ROLES, "Choose a role");

/** Owners manage everyone; admins can add and change support and viewers. Squall always keeps an owner. */
function canGrant(by: PlatformRole, role: PlatformRole) {
  return by === "owner" || (by === "admin" && (role === "support" || role === "viewer"));
}

export async function addStaff(actor: Who, emailRaw: string, roleRaw: string) {
  const staff = await requireStaff(actor, "admin");
  const role = parse(roleInput, roleRaw);
  const email = parse(z.email("Enter their email"), emailRaw.trim().toLowerCase());
  if (!canGrant(staff.role, role)) throw forbidden("Only a Squall owner can give that role.");
  const [u] = await systemDb().select({ id: user.id, name: user.name, bannedAt: user.bannedAt }).from(user).where(eq(user.email, email));
  if (!u) throw precondition("No Squall account uses that email. Ask them to sign up first.");
  if (u.bannedAt) throw precondition("That person is banned.");
  const [existing] = await systemDb().select({ role: platformStaff.role }).from(platformStaff).where(eq(platformStaff.userId, u.id));
  if (existing) throw conflict(`They're already on Squall staff as ${existing.role}.`);
  await systemDb().insert(platformStaff).values({ userId: u.id, role, addedBy: staff.userId });
  await log(staff, "staff.add", "staff", u.id, `${u.name} · ${email}`, { role });
}

async function ownerCount() {
  const [{ n }] = await systemDb().select({ n: count() }).from(platformStaff).where(eq(platformStaff.role, "owner"));
  return Number(n);
}

export async function changeStaffRole(actor: Who, userId: string, roleRaw: string) {
  const staff = await requireStaff(actor, "admin");
  const role = parse(roleInput, roleRaw);
  const [cur] = await systemDb().select({ role: platformStaff.role, name: user.name, email: user.email }).from(platformStaff).innerJoin(user, eq(user.id, platformStaff.userId)).where(eq(platformStaff.userId, userId));
  if (!cur) throw notFound("Staff member");
  if (!canGrant(staff.role, role) || !canGrant(staff.role, cur.role)) throw forbidden("Only a Squall owner can change that.");
  if (cur.role === "owner" && role !== "owner" && (await ownerCount()) <= 1) throw precondition("Squall needs at least one owner.");
  await systemDb().update(platformStaff).set({ role }).where(eq(platformStaff.userId, userId));
  await log(staff, "staff.role", "staff", userId, `${cur.name} · ${cur.email}`, { from: cur.role, to: role });
}

export async function removeStaff(actor: Who, userId: string) {
  const staff = await requireStaff(actor, "admin");
  const [cur] = await systemDb().select({ role: platformStaff.role, name: user.name, email: user.email }).from(platformStaff).innerJoin(user, eq(user.id, platformStaff.userId)).where(eq(platformStaff.userId, userId));
  if (!cur) return;
  if (!canGrant(staff.role, cur.role)) throw forbidden("Only a Squall owner can remove them.");
  if (cur.role === "owner" && (await ownerCount()) <= 1) throw precondition("Squall needs at least one owner.");
  await systemDb().delete(platformStaff).where(eq(platformStaff.userId, userId));
  await log(staff, "staff.remove", "staff", userId, `${cur.name} · ${cur.email}`, { role: cur.role });
}

// ---------- Who may use the AI ----------

/** Everyone a Squall owner gave the AI to. Owners don't need it: they have the AI when their own key is connected. */
export async function listAiAccess(actor: Who) {
  await requireStaff(actor, "owner");
  return systemDb()
    .select({
      userId: aiAccess.userId,
      name: user.name,
      email: user.email,
      bannedAt: user.bannedAt,
      createdAt: aiAccess.createdAt,
      businesses: sql<string | null>`(select string_agg(o.name, ', ' order by m.created_at) from memberships m join organizations o on o.id = m.organization_id join roles r on r.id = m.role_id where m.user_id = ${aiAccess.userId} and m.status = 'active' and r.key = 'owner' and o.deleted_at is null)`,
    })
    .from(aiAccess)
    .innerJoin(user, eq(user.id, aiAccess.userId))
    .orderBy(aiAccess.createdAt);
}

async function giveAi(staff: Staff, u: { id: string; name: string; email: string; bannedAt: Date | null } | undefined, missing: string) {
  if (!u) throw precondition(missing);
  if (u.bannedAt) throw precondition("That person is banned.");
  const done = await systemDb().insert(aiAccess).values({ userId: u.id, grantedBy: staff.userId }).onConflictDoNothing().returning({ id: aiAccess.userId });
  if (!done.length) throw conflict(`${u.name} has the AI already.`);
  await log(staff, "ai.give", "person", u.id, `${u.name} · ${u.email}`);
  return u.name;
}
const person = { id: user.id, name: user.name, email: user.email, bannedAt: user.bannedAt };

export async function giveAiByEmail(actor: Who, emailRaw: string) {
  const staff = await requireStaff(actor, "owner");
  const email = parse(z.email("Enter their email"), emailRaw.trim().toLowerCase());
  const [u] = await systemDb().select(person).from(user).where(eq(user.email, email));
  return giveAi(staff, u, "No Squall account uses that email. Ask them to sign up first.");
}
export async function giveAiTo(actor: Who, userId: string) {
  const staff = await requireStaff(actor, "owner");
  const [u] = await systemDb().select(person).from(user).where(eq(user.id, parse(z.uuid(), userId)));
  return giveAi(staff, u, "That person has no Squall account any more.");
}

/** From the next click on, nothing of the AI works for them. What they taught it stays with their business. */
export async function takeAiFrom(actor: Who, userId: string) {
  const staff = await requireStaff(actor, "owner");
  const [gone] = await systemDb().delete(aiAccess).where(eq(aiAccess.userId, parse(z.uuid(), userId))).returning({ id: aiAccess.userId });
  if (!gone) return;
  const [u] = await systemDb().select(person).from(user).where(eq(user.id, userId));
  await log(staff, "ai.take", "person", userId, u ? `${u.name} · ${u.email}` : null);
}

// ---------- Activity ----------

function auditFor(targetType: string, targetId: string) {
  return systemDb()
    .select({ id: platformAudit.id, action: platformAudit.action, detail: platformAudit.detail, createdAt: platformAudit.createdAt, by: user.name })
    .from(platformAudit)
    .leftJoin(user, eq(user.id, platformAudit.actorUserId))
    .where(and(eq(platformAudit.targetType, targetType), eq(platformAudit.targetId, targetId)))
    .orderBy(desc(platformAudit.createdAt))
    .limit(30);
}

export async function listActivity(actor: Who, limit = 200) {
  await requireStaff(actor);
  return systemDb()
    .select({ id: platformAudit.id, action: platformAudit.action, targetType: platformAudit.targetType, targetId: platformAudit.targetId, targetName: platformAudit.targetName, detail: platformAudit.detail, createdAt: platformAudit.createdAt, by: user.name })
    .from(platformAudit)
    .leftJoin(user, eq(user.id, platformAudit.actorUserId))
    .orderBy(desc(platformAudit.createdAt))
    .limit(limit);
}

export { roleAtLeast };
