import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { clientAccounts, clientPlans, clientTemplates, memberships, organizations, outboundProspects, platformAudit, roles, user } from "@/server/db/schema";
import { clientState, describeTemplate } from "@/lib/client-templates";
import { appUrl } from "@/lib/app-url";
import { INDUSTRY_KEYS } from "@/lib/industries";
import { parseMoneyToCents as parseMoney } from "@/lib/money";
import { regionTimezone } from "@/lib/regions";
import { slugify } from "@/lib/utils";
import { billingProvider, billingReady } from "@/server/integrations/billing";
import { loadActor } from "@/server/auth/context";
import { query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { conflict, forbidden, invalid, notFound, precondition } from "../_core/errors";
import { creditClient } from "../affiliates/credit";
import { assertAgency, recordActivity } from "../outbound/gate";
import { requirePlatformOwner } from "../platform";
import { setComped, setSuspended } from "../platform/admin";
import { listMyBusinesses, setupOrganization } from "../organizations";
import { inviteMember, inviteMemberAndEmail } from "../team";
import { loadTemplate, readTemplate } from "./template";

/**
 * Selling Squall to clients. The agency makes its own plans, prices and account templates, and opens an account for
 * each client. Every client is a normal, separate business; what's special is only its price and who set it up.
 *
 * Client money lands in the platform's own Stripe account, so on top of the outbound agency lock this needs the person
 * to be a Squall platform owner. A caller who works at the agency gets neither.
 */
export async function guard(actor: Actor) {
  await query(actor, "leads.view", (tx) => assertAgency(tx, actor));
  await requirePlatformOwner(actor);
}

export const canSellAccounts = (actor: Actor) => guard(actor).then(
  () => true,
  () => false,
);

const log = (actor: Actor, action: string, targetId: string, targetName: string, detail: Record<string, unknown> = {}) =>
  systemDb().insert(platformAudit).values({ actorUserId: actor.userId, action, targetType: "business", targetId, targetName, detail });

const money = (label: string, max = 100_000_00) =>
  z.string().trim().transform((v, ctx) => {
    const c = v === "" ? 0 : parseMoney(v);
    if (c === null || c < 0 || c > max) {
      ctx.addIssue({ code: "custom", message: `Enter the ${label} as an amount, like 97` });
      return z.NEVER;
    }
    return c;
  });
const optionalInt = (min: number, max: number, msg: string) =>
  z.string().trim().transform((v, ctx) => {
    if (!v) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) {
      ctx.addIssue({ code: "custom", message: msg });
      return z.NEVER;
    }
    return n;
  });

// ---------- Plans ----------

const planInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Name the plan").max(60),
  blurb: z.string().trim().max(200).default("").transform((v) => v || null),
  price: money("monthly price"),
  setup: money("setup fee"),
  trialDays: optionalInt(0, 90, "Free trials can be up to 90 days").transform((v) => v ?? 0),
  maxPeople: optionalInt(1, 500, "Enter how many people, or leave it blank for any size"),
  includes: z.string().max(2000).default("").transform((v) => v.split("\n").map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 12)),
  templateId: z.union([z.uuid(), z.literal("")]).default("").transform((v) => v || null),
  selfServe: z.boolean().default(false),
});

async function ownTemplate(actor: Actor, id: string) {
  const [t] = await systemDb().select().from(clientTemplates).where(and(eq(clientTemplates.id, id), eq(clientTemplates.organizationId, actor.organizationId)));
  if (!t) throw notFound("Template");
  return t;
}

async function ownPlan(actor: Actor, id: string) {
  const [p] = await systemDb().select().from(clientPlans).where(and(eq(clientPlans.id, id), eq(clientPlans.organizationId, actor.organizationId)));
  if (!p) throw notFound("Plan");
  return p;
}

/** Saves a plan. Clients already on it keep the price they joined at. */
export async function savePlan(actor: Actor, raw: z.input<typeof planInput>) {
  await guard(actor);
  const { id, price, setup, ...v } = planInput.parse(raw);
  // Stripe can't charge less than 50 cents, and a free client is made with "Make it free" instead.
  if (price < 100) throw invalid("The monthly price has to be at least $1. You can make a single client free from their page.");
  if (v.templateId) await ownTemplate(actor, v.templateId);
  const values = { ...v, priceCents: price, setupCents: setup };
  if (id) {
    await ownPlan(actor, id);
    await withSystemTenant(actor, (tx) => tx.update(clientPlans).set(values).where(eq(clientPlans.id, id)));
    return { id };
  }
  const slug = `${slugify(v.name).slice(0, 40) || "plan"}-${crypto.randomUUID().slice(0, 6)}`;
  const [p] = await withSystemTenant(actor, (tx) => tx.insert(clientPlans).values({ organizationId: actor.organizationId, ...values, slug }).returning({ id: clientPlans.id }));
  return p;
}

export async function archivePlan(actor: Actor, id: string) {
  await guard(actor);
  await ownPlan(actor, id);
  await withSystemTenant(actor, (tx) => tx.update(clientPlans).set({ archivedAt: new Date(), selfServe: false }).where(eq(clientPlans.id, id)));
}

// ---------- Templates ----------

const templateInput = z.object({ id: z.uuid().optional(), name: z.string().trim().min(2, "Name the template").max(80), description: z.string().trim().max(300).default("").transform((v) => v || null), sourceOrgId: z.uuid("Choose a business to copy") });

/** Copies the setup of one of the person's own businesses. Saving over a template refreshes it. */
export async function captureTemplate(actor: Actor, raw: z.input<typeof templateInput>) {
  await guard(actor);
  const v = templateInput.parse(raw);
  const mine = (await listMyBusinesses(actor.userId!)).find((b) => b.id === v.sourceOrgId && b.roleKey === "owner");
  if (!mine) throw forbidden("You can only copy a business you own.");
  const data = await withSystemTenant({ organizationId: v.sourceOrgId, userId: actor.userId }, (tx) => readTemplate(tx, v.sourceOrgId));
  const values = { name: v.name, description: v.description, sourceOrgId: v.sourceOrgId, data };
  const id = v.id;
  if (id) {
    await ownTemplate(actor, id);
    await withSystemTenant(actor, (tx) => tx.update(clientTemplates).set(values).where(eq(clientTemplates.id, id)));
    return { id, holds: describeTemplate(data) };
  }
  const [t] = await withSystemTenant(actor, (tx) => tx.insert(clientTemplates).values({ organizationId: actor.organizationId, ...values, createdBy: actor.userId }).returning({ id: clientTemplates.id }));
  return { id: t.id, holds: describeTemplate(data) };
}

export async function deleteTemplate(actor: Actor, id: string) {
  await guard(actor);
  await ownTemplate(actor, id);
  await withSystemTenant(actor, (tx) => tx.delete(clientTemplates).where(eq(clientTemplates.id, id)));
}

// ---------- Accounts ----------

const clientInput = z.object({
  name: z.string().trim().min(2, "Enter the business name").max(120),
  ownerName: z.string().trim().min(2, "Enter the owner's name").max(120),
  ownerEmail: z.string().trim().toLowerCase().pipe(z.email("Enter the owner's email")),
  country: z.enum(["CA", "US"]).default("CA"),
  province: z.string().length(2, "Choose a province or state"),
  industries: z.array(z.enum(INDUSTRY_KEYS)).min(1, "Choose what they do"),
  planId: z.uuid("Choose a plan"),
  /** Blank: the plan's own price. */
  price: z.string().trim().default(""),
  setup: z.string().trim().default(""),
  templateId: z.union([z.uuid(), z.literal("")]).default(""),
  prospectId: z.union([z.uuid(), z.literal("")]).default(""),
  emailInvite: z.boolean().default(false),
});

/**
 * Opens an account for a client: the business, its plan and its template, with the agency's owner inside to finish
 * setting it up. The client's owner joins through an invitation, and their free trial starts when they do.
 */
export async function createClient(actor: Actor, raw: z.input<typeof clientInput>) {
  await guard(actor);
  const v = clientInput.parse(raw);
  if (v.industries.includes("agency")) throw invalid("A client can't be an outbound agency.");
  const plan = await ownPlan(actor, v.planId);
  if (plan.archivedAt) throw precondition("That plan was removed. Choose another.");
  const priceCents = v.price ? money("monthly price").parse(v.price) : plan.priceCents;
  const setupCents = v.setup ? money("setup fee").parse(v.setup) : plan.setupCents;
  if (priceCents < 100) throw invalid("The monthly price has to be at least $1. You can make them free afterwards.");
  const template = v.templateId ? await ownTemplate(actor, v.templateId) : null;
  if (v.ownerEmail === actor.userEmail?.toLowerCase()) throw invalid("Use the client's email. You're added to the account already.");
  let prospect: { id: string; company: string } | null = null;
  if (v.prospectId) {
    [prospect] = await systemDb().select({ id: outboundProspects.id, company: outboundProspects.company }).from(outboundProspects).where(and(eq(outboundProspects.id, v.prospectId), eq(outboundProspects.organizationId, actor.organizationId)));
    if (!prospect) throw notFound("Prospect");
    const [dup] = await systemDb().select({ id: clientAccounts.id }).from(clientAccounts).where(eq(clientAccounts.prospectId, prospect.id));
    if (dup) throw conflict(`${prospect.company} already has an account.`);
  }

  const { organizationId: clientOrgId } = await setupOrganization(
    actor.userId!,
    { name: v.name, country: v.country, province: v.province, timezone: regionTimezone(v.country, v.province) ?? "America/Halifax", industries: v.industries, email: v.ownerEmail },
    {
      additional: true,
      client: true,
      after: async (tx, orgId) => {
        const [acct] = await tx.insert(clientAccounts).values({ organizationId: actor.organizationId, clientOrgId: orgId, planId: plan.id, planName: plan.name, priceCents, setupCents, trialDays: plan.trialDays, maxPeople: plan.maxPeople, includes: plan.includes, ownerName: v.ownerName, ownerEmail: v.ownerEmail, prospectId: prospect?.id ?? null, createdBy: actor.userId }).returning({ id: clientAccounts.id });
        await creditClient(tx, actor.organizationId, { accountId: acct.id, email: v.ownerEmail, prospectId: prospect?.id });
        if (template) await loadTemplate(tx, orgId, template.data, "fresh");
        if (prospect) await recordActivity(tx, actor, prospect.id, { kind: "client", title: `Account opened on the ${plan.name} plan`, link: "/outbound/clients" });
      },
    },
  );
  await log(actor, "business.client_created", clientOrgId, v.name, { plan: plan.name, priceCents, setupCents });
  const invite = await invite_(actor, clientOrgId, { email: v.ownerEmail, name: v.ownerName }, v.emailInvite);
  return { clientOrgId, ...invite };
}

/** Invites the client's owner. The link always comes back, so it can be sent by hand when email isn't wanted. */
async function invite_(actor: Actor, clientOrgId: string, to: { email: string; name: string | null }, send: boolean) {
  const inside = await loadActor(actor.userId!, clientOrgId);
  if (inside?.organizationId !== clientOrgId) throw precondition("You're no longer in this account, so you can't invite people to it.");
  const [role] = await systemDb().select({ id: roles.id }).from(roles).where(and(eq(roles.organizationId, clientOrgId), eq(roles.key, "owner")));
  const as: Actor = { ...inside, userName: actor.userName, userEmail: actor.userEmail };
  const input = { email: to.email, name: to.name ?? "", roleId: role.id };
  if (!send) {
    const r = await inviteMember.orThrow(as, input);
    return { inviteUrl: `${appUrl()}/invite/${r.token}`, emailed: false, emailError: null };
  }
  const r = await inviteMemberAndEmail(as, input);
  if (!r.ok) throw precondition(r.error.message);
  return { inviteUrl: r.data.inviteUrl, emailed: r.data.emailStatus === "sent", emailError: r.data.emailError ?? null };
}

async function ownAccount(actor: Actor, id: string) {
  const [a] = await systemDb()
    .select({ a: clientAccounts, org: organizations })
    .from(clientAccounts)
    .innerJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId))
    .where(and(eq(clientAccounts.id, id), eq(clientAccounts.organizationId, actor.organizationId)));
  if (!a) throw notFound("Client");
  return a;
}

/** A fresh invitation link for an owner who hasn't joined. The old link stops working. */
export async function resendInvite(actor: Actor, id: string, send: boolean) {
  await guard(actor);
  const { a } = await ownAccount(actor, id);
  if (a.startedAt) throw precondition("They've already joined.");
  if (!a.ownerEmail) throw precondition("There's no email for their owner.");
  return invite_(actor, a.clientOrgId, { email: a.ownerEmail, name: a.ownerName }, send);
}

const changeInput = z.object({ planId: z.uuid("Choose a plan"), price: z.string().trim().default("") });

/** Moves a client to another plan, or another price. A running subscription changes from their next bill. */
export async function changeClientPlan(actor: Actor, id: string, raw: z.input<typeof changeInput>) {
  await guard(actor);
  const v = changeInput.parse(raw);
  const { a, org } = await ownAccount(actor, id);
  const plan = await ownPlan(actor, v.planId);
  const priceCents = v.price ? money("monthly price").parse(v.price) : plan.priceCents;
  if (priceCents < 100) throw invalid("The monthly price has to be at least $1.");
  const live = org.billingSubscriptionId && (org.billingStatus === "active" || org.billingStatus === "past_due" || org.billingStatus === "trialing");
  // Stripe first: if it refuses, the price shown here must not change either.
  if (live && (await billingReady())) {
    const p = billingProvider();
    if (!p.changeCustomPlan) throw precondition("Subscriptions can't be changed here.");
    await p.changeCustomPlan(org.billingSubscriptionId!, { name: plan.name, cents: priceCents });
  }
  await withSystemTenant(actor, (tx) => tx.update(clientAccounts).set({ planId: plan.id, planName: plan.name, priceCents, maxPeople: plan.maxPeople, includes: plan.includes }).where(eq(clientAccounts.id, a.id)));
  await log(actor, "business.client_plan", org.id, org.name, { from: { plan: a.planName, cents: a.priceCents }, to: { plan: plan.name, cents: priceCents } });
}

/** Paused clients can sign in and look, but can't change anything. Stripe keeps charging unless they cancel. */
export async function pauseClient(actor: Actor, id: string, reason: string | null) {
  await guard(actor);
  const { org } = await ownAccount(actor, id);
  await setSuspended(actor, org.id, reason !== null, reason ?? undefined);
}

export async function setClientFree(actor: Actor, id: string, free: boolean) {
  await guard(actor);
  const { org, a } = await ownAccount(actor, id);
  await setComped(actor, org.id, free, a.trialDays);
}

/** Adds what's missing from a template. Nothing the client already has is changed. */
export async function loadIntoClient(actor: Actor, id: string, templateId: string) {
  await guard(actor);
  const { a, org } = await ownAccount(actor, id);
  const t = await ownTemplate(actor, templateId);
  await insideOrThrow(actor, a.clientOrgId);
  const added = await withSystemTenant({ organizationId: a.clientOrgId, userId: actor.userId }, (tx) => loadTemplate(tx, a.clientOrgId, t.data, "add"));
  await log(actor, "business.client_template", org.id, org.name, { template: t.name, added });
  return added;
}

async function insideOrThrow(actor: Actor, clientOrgId: string) {
  const [m] = await systemDb().select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, clientOrgId), eq(memberships.userId, actor.userId!), eq(memberships.status, "active")));
  if (!m) throw precondition("You're no longer in this account. Ask the client to invite you first.");
  return m;
}

/** The agency's owner steps out of a client's account. Only once the client has an owner of their own. */
export async function leaveClient(actor: Actor, id: string) {
  await guard(actor);
  const { a, org } = await ownAccount(actor, id);
  const mine = await insideOrThrow(actor, a.clientOrgId);
  const others = await systemDb()
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, a.clientOrgId), eq(memberships.status, "active"), eq(roles.key, "owner"), sql`${memberships.userId} <> ${actor.userId}`));
  if (!others.length) throw precondition("Their owner hasn't joined yet, so leaving would lock everyone out.");
  await withSystemTenant(actor, (tx) => tx.update(memberships).set({ status: "deactivated", deactivatedAt: new Date() }).where(eq(memberships.id, mine.id)));
  await log(actor, "business.client_left", org.id, org.name);
}

/** Everything on the Clients page. */
export async function clientsOverview(actor: Actor, now = new Date()) {
  await guard(actor);
  const db = systemDb();
  const [plans, templates, rows, mine, prospects, ready] = await Promise.all([
    db.select().from(clientPlans).where(and(eq(clientPlans.organizationId, actor.organizationId), isNull(clientPlans.archivedAt))).orderBy(asc(clientPlans.priceCents)),
    db.select().from(clientTemplates).where(eq(clientTemplates.organizationId, actor.organizationId)).orderBy(asc(clientTemplates.name)),
    db
      .select({
        a: clientAccounts,
        name: organizations.name,
        status: organizations.billingStatus,
        trialEndsAt: organizations.trialEndsAt,
        suspendedAt: organizations.suspendedAt,
        discountPercent: organizations.discountPercent,
        discountUntil: organizations.discountUntil,
        people: sql<number>`(select count(*) from memberships m where m.organization_id = ${clientAccounts.clientOrgId} and m.status = 'active' and not exists (select 1 from platform_staff s where s.user_id = m.user_id))::int`,
        inside: sql<boolean>`exists (select 1 from memberships m where m.organization_id = ${clientAccounts.clientOrgId} and m.user_id = ${actor.userId} and m.status = 'active')`,
        lastSeen: sql<string | null>`(select max(s.updated_at) from session s join memberships m on m.user_id = s.user_id where m.organization_id = ${clientAccounts.clientOrgId} and not exists (select 1 from platform_staff p where p.user_id = m.user_id))`,
      })
      .from(clientAccounts)
      .innerJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId))
      .where(and(eq(clientAccounts.organizationId, actor.organizationId), isNull(organizations.deletedAt)))
      .orderBy(desc(clientAccounts.createdAt)),
    listMyBusinesses(actor.userId!),
    db
      .select({ id: outboundProspects.id, company: outboundProspects.company, contact: outboundProspects.contactName, email: outboundProspects.email, region: outboundProspects.region })
      .from(outboundProspects)
      .where(and(eq(outboundProspects.organizationId, actor.organizationId), eq(outboundProspects.stage, "won"), sql`not exists (select 1 from client_accounts c where c.prospect_id = ${outboundProspects.id})`))
      .orderBy(asc(outboundProspects.company))
      .limit(200),
    billingReady(),
  ]);
  const accounts = rows.map(({ a, ...r }) => {
    const state = clientState({ status: r.status, suspended: !!r.suspendedAt, started: !!a.startedAt, trialEndsAt: r.trialEndsAt }, now);
    const off = r.discountPercent && (!r.discountUntil || r.discountUntil > now) ? r.discountPercent : 0;
    return { id: a.id, orgId: a.clientOrgId, name: r.name, planId: a.planId, planName: a.planName, priceCents: Math.round((a.priceCents * (100 - off)) / 100), setupCents: a.setupCents, maxPeople: a.maxPeople, ownerName: a.ownerName, ownerEmail: a.ownerEmail, joined: !!a.startedAt, state, trialEndsAt: r.trialEndsAt, people: r.people, inside: r.inside, lastSeen: r.lastSeen ? new Date(r.lastSeen) : null, billed: r.status === "active" || r.status === "past_due" };
  });
  const billed = accounts.filter((a) => a.billed);
  const own = new Set(accounts.map((a) => a.orgId));
  return {
    billingOn: ready,
    accounts,
    mrrCents: billed.reduce((n, a) => n + a.priceCents, 0),
    paying: billed.length,
    trialCents: accounts.filter((a) => a.state === "trial").reduce((n, a) => n + a.priceCents, 0),
    plans: plans.map((p) => ({ ...p, clients: accounts.filter((a) => a.planId === p.id).length, joinUrl: `${appUrl()}/join/${p.slug}` })),
    templates: templates.map(({ data, ...t }) => ({ ...t, holds: describeTemplate(data) })),
    /** Businesses a template can be copied from: theirs, not a client's. */
    sources: mine.filter((b) => b.roleKey === "owner" && !own.has(b.id) && b.id !== actor.organizationId).map((b) => ({ id: b.id, name: b.name })),
    wonProspects: prospects,
  };
}

/** The client account made from a prospect, for the prospect's page. */
export async function clientOfProspect(actor: Actor, prospectId: string) {
  if (!(await canSellAccounts(actor))) return { can: false as const, account: null };
  const [a] = await systemDb()
    .select({ id: clientAccounts.id, name: organizations.name, planName: clientAccounts.planName })
    .from(clientAccounts)
    .innerJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId))
    .where(and(eq(clientAccounts.prospectId, prospectId), eq(clientAccounts.organizationId, actor.organizationId)));
  return { can: true as const, account: a ?? null };
}

// ---------- Signing up from a public plan page ----------

/** A plan people can join by themselves. Null once it's switched off or removed. */
export async function publicPlan(slug: string) {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const [p] = await systemDb()
    .select({ p: clientPlans, agency: organizations.name, logoUrl: organizations.logoUrl, color: organizations.branding })
    .from(clientPlans)
    .innerJoin(organizations, eq(organizations.id, clientPlans.organizationId))
    .where(and(eq(clientPlans.slug, slug), eq(clientPlans.selfServe, true), isNull(clientPlans.archivedAt), isNull(organizations.deletedAt), isNull(organizations.suspendedAt), eq(organizations.billingStatus, "exempt"), sql`'agency' = any(${organizations.industries})`));
  return p ?? null;
}

/** Puts a business that just signed up from a plan page on that plan. Their own picks at sign-up are kept. */
export async function joinPlan(clientOrgId: string, userId: string, slug: string, affiliate: string | null = null) {
  const found = await publicPlan(slug);
  if (!found) return false;
  const { p } = found;
  const [who] = await systemDb().select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
  const [o] = await systemDb().select({ status: organizations.billingStatus }).from(organizations).where(eq(organizations.id, clientOrgId));
  if (o?.status !== "trialing") return false;
  const template = p.templateId ? (await systemDb().select().from(clientTemplates).where(and(eq(clientTemplates.id, p.templateId), eq(clientTemplates.organizationId, p.organizationId))))[0] : null;
  return withSystemTenant({ organizationId: clientOrgId, userId }, async (tx) => {
    const now = new Date();
    const [row] = await tx
      .insert(clientAccounts)
      .values({ organizationId: p.organizationId, clientOrgId, planId: p.id, planName: p.name, priceCents: p.priceCents, setupCents: p.setupCents, trialDays: p.trialDays, maxPeople: p.maxPeople, includes: p.includes, startedAt: now, ownerName: who?.name, ownerEmail: who?.email })
      .onConflictDoNothing()
      .returning({ id: clientAccounts.id });
    if (!row) return false;
    await creditClient(tx, p.organizationId, { accountId: row.id, email: who?.email ?? null }, affiliate);
    await tx.update(organizations).set({ trialEndsAt: new Date(now.getTime() + p.trialDays * 86400_000) }).where(eq(organizations.id, clientOrgId));
    if (template) await loadTemplate(tx, clientOrgId, template.data, "add");
    return true;
  });
}

