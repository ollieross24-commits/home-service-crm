import "server-only";
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { customers, estimates, invoices, jobs, leads } from "@/server/db/schema";
import { customerVisibility } from "../customers";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { CARD_KINDS, type CardKind, type ChatCard } from "@/lib/chat-cards";

export { CARD_KINDS, type CardKind, type ChatCard };

const money = (cents: number | null, currency: string) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: 0 }).format((cents ?? 0) / 100);

/** What each kind needs before someone can share it (or see where it goes). */
export function canSeeKind(actor: Actor, kind: CardKind) {
  switch (kind) {
    case "customer":
      return can(actor, "customers.view") || can(actor, "customers.view_assigned");
    case "lead":
      return can(actor, "leads.view");
    case "job":
      return can(actor, "jobs.view") || can(actor, "jobs.view_assigned");
    case "estimate":
      return can(actor, "estimates.view");
    case "invoice":
      return can(actor, "invoices.view");
  }
}

function assignedOnly(actor: Actor): SQL | undefined {
  if (can(actor, "jobs.view")) return undefined;
  return or(
    sql`exists (select 1 from job_assignments ja where ja.job_id = ${jobs.id} and ja.user_id = ${actor.userId} and ja.active)`,
    eq(jobs.salespersonId, actor.userId!),
    eq(jobs.createdBy, actor.userId!),
  );
}

/** Records someone can drop into the team chat. An empty search lists the most recent ones. */
export async function shareableRecords(actor: Actor, kind: CardKind, raw: string, byId?: string): Promise<ChatCard[]> {
  if (!canSeeKind(actor, kind)) return [];
  const q = byId ? "" : raw.trim().slice(0, 80);
  const like = `%${q}%`;
  const num = /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
  return query(actor, null, async (tx) => {
    const org = actor.organizationId;
    if (kind === "customer") {
      const digits = q.replace(/\D/g, "");
      const rows = await tx
        .select({ id: customers.id, name: customers.displayName, phone: customers.phone, email: customers.email })
        .from(customers)
        .where(and(eq(customers.organizationId, org), byId ? eq(customers.id, byId) : undefined, isNull(customers.deletedAt), customerVisibility(actor), q ? or(ilike(customers.displayName, like), ilike(customers.email, like), digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined) : undefined))
        .orderBy(desc(customers.updatedAt))
        .limit(8);
      return rows.map((r) => ({ kind, id: r.id, title: r.name, subtitle: r.phone ?? r.email ?? null }));
    }
    if (kind === "lead") {
      const rows = await tx
        .select({ id: leads.id, name: leads.displayName, address: leads.addressLine1, phone: leads.phone })
        .from(leads)
        .where(and(eq(leads.organizationId, org), byId ? eq(leads.id, byId) : undefined, isNull(leads.deletedAt), q ? or(ilike(leads.displayName, like), ilike(leads.addressLine1, like), ilike(leads.email, like)) : undefined))
        .orderBy(desc(leads.updatedAt))
        .limit(8);
      return rows.map((r) => ({ kind, id: r.id, title: r.name, subtitle: r.address ?? r.phone ?? null }));
    }
    if (kind === "job") {
      const rows = await tx
        .select({ id: jobs.id, number: jobs.number, title: jobs.title, customer: customers.displayName, status: jobs.status, startsAt: jobs.startsAt })
        .from(jobs)
        .innerJoin(customers, eq(customers.id, jobs.customerId))
        .where(and(eq(jobs.organizationId, org), byId ? eq(jobs.id, byId) : undefined, isNull(jobs.deletedAt), assignedOnly(actor), num ? eq(jobs.number, num) : q ? or(ilike(jobs.title, like), ilike(customers.displayName, like)) : undefined))
        .orderBy(desc(jobs.updatedAt))
        .limit(8);
      return rows.map((r) => ({
        kind,
        id: r.id,
        title: `Job #${r.number} · ${r.customer}`,
        subtitle: [r.title, r.status.replace(/_/g, " "), r.startsAt ? r.startsAt.toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: actor.timezone }) : null].filter(Boolean).join(" · "),
      }));
    }
    if (kind === "estimate") {
      const rows = await tx
        .select({ id: estimates.id, number: estimates.number, title: estimates.title, status: estimates.status, total: estimates.totalCents, customer: customers.displayName, lead: leads.displayName })
        .from(estimates)
        .leftJoin(customers, eq(customers.id, estimates.customerId))
        .leftJoin(leads, eq(leads.id, estimates.leadId))
        .where(and(eq(estimates.organizationId, org), byId ? eq(estimates.id, byId) : undefined, isNull(estimates.deletedAt), num ? eq(estimates.number, num) : q ? or(ilike(estimates.title, like), ilike(customers.displayName, like), ilike(leads.displayName, like)) : undefined))
        .orderBy(desc(estimates.updatedAt))
        .limit(8);
      return rows.map((r) => ({ kind, id: r.id, title: `Estimate #${r.number} · ${r.customer ?? r.lead ?? "No customer"}`, subtitle: [money(r.total, actor.currency), r.status].join(" · ") }));
    }
    const rows = await tx
      .select({ id: invoices.id, number: invoices.number, status: invoices.status, total: invoices.totalCents, customer: customers.displayName })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(eq(invoices.organizationId, org), byId ? eq(invoices.id, byId) : undefined, num ? eq(invoices.number, num) : q ? ilike(customers.displayName, like) : undefined))
      .orderBy(desc(invoices.updatedAt))
      .limit(8);
    return rows.map((r) => ({ kind, id: r.id, title: `Invoice #${r.number} · ${r.customer}`, subtitle: [money(r.total, actor.currency), r.status.replace(/_/g, " ")].join(" · ") }));
  });
}

/** Looks the record up again when it's shared, so nobody can post a card for something they can't open. */
export async function resolveCard(actor: Actor, kind: CardKind, id: string): Promise<ChatCard | null> {
  return (await shareableRecords(actor, kind, "", id))[0] ?? null;
}
