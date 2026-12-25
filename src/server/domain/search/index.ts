import "server-only";
import { customerVisibility } from "../customers";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import { customers, estimates, jobs, leads, memberships, outboundProspects, user } from "@/server/db/schema";
import { isNull, desc } from "drizzle-orm";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { audienceSql } from "../outbound/contacts";
import { agencyQuery } from "../outbound/gate";
import { formatPhone } from "@/lib/phone";

export type SearchResult = { type: string; id: string; title: string; subtitle?: string; href: string };

type Provider = (actor: Actor, q: string) => Promise<SearchResult[]>;

const providers: Provider[] = [
  async (actor, q) => {
    if (!can(actor, "team.view")) return [];
    const pattern = `%${q}%`;
    const rows = await query(actor, null, (tx) =>
      tx
        .select({ id: memberships.id, name: user.name, email: user.email, title: memberships.title })
        .from(memberships)
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(and(eq(memberships.organizationId, actor.organizationId), or(ilike(user.name, pattern), ilike(user.email, pattern))))
        .limit(5),
    );
    return rows.map((r) => ({ type: "Team", id: r.id, title: r.name, subtitle: r.title ?? r.email, href: `/team?member=${r.id}` }));
  },
  async (actor, q) => {
    if (!can(actor, "customers.view") && !can(actor, "customers.view_assigned")) return [];
    const digits = q.replace(/\D/g, "");
    const rows = await query(actor, null, (tx) =>
      tx
        .select({ id: customers.id, name: customers.displayName, phone: customers.phone, email: customers.email })
        .from(customers)
        .where(and(eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt), customerVisibility(actor), or(ilike(customers.displayName, `%${q}%`), ilike(customers.email, `%${q}%`), digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined)))
        .limit(6),
    );
    return rows.map((r) => ({ type: "Customers", id: r.id, title: r.name, subtitle: r.phone ?? r.email ?? undefined, href: `/customers/${r.id}` }));
  },
  async (actor, q) => {
    if (!can(actor, "leads.view")) return [];
    const rows = await query(actor, null, (tx) =>
      tx
        .select({ id: leads.id, name: leads.displayName, address: leads.addressLine1 })
        .from(leads)
        .where(and(eq(leads.organizationId, actor.organizationId), isNull(leads.deletedAt), isNull(leads.customerId), or(ilike(leads.displayName, `%${q}%`), ilike(leads.email, `%${q}%`), ilike(leads.addressLine1, `%${q}%`))))
        .limit(5),
    );
    return rows.map((r) => ({ type: "Leads", id: r.id, title: r.name, subtitle: r.address ?? undefined, href: `/leads/${r.id}` }));
  },
  // Outbound sales: the business, its main contact, or anybody else there. Refused, so empty, for everyone but the agency.
  async (actor, q) => {
    if (!can(actor, "leads.view")) return [];
    const l = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = await agencyQuery(actor, "leads.view", (tx) =>
      tx
        .select({ id: outboundProspects.id, company: outboundProspects.company, contact: outboundProspects.contactName, phone: outboundProspects.phone, other: sql<string | null>`(select e.name from outbound_people e where e.prospect_id = outbound_prospects.id and (e.name ilike ${l} or e.email ilike ${l}) limit 1)` })
        .from(outboundProspects)
        .where(audienceSql(actor.organizationId, { q }))
        .orderBy(desc(outboundProspects.updatedAt))
        .limit(6),
    );
    return rows.map((r) => ({ type: "Prospects", id: r.id, title: r.company, subtitle: r.other ?? r.contact ?? (r.phone ? formatPhone(r.phone) : undefined), href: `/outbound/prospects/${r.id}` }));
  },
  async (actor, q) => {
    if (!can(actor, "jobs.view")) return [];
    const num = /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
    const rows = await query(actor, null, (tx) =>
      tx
        .select({ id: jobs.id, number: jobs.number, title: jobs.title, customer: customers.displayName, status: jobs.status })
        .from(jobs)
        .innerJoin(customers, eq(customers.id, jobs.customerId))
        .where(and(eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), num ? eq(jobs.number, num) : or(ilike(jobs.title, `%${q}%`), ilike(customers.displayName, `%${q}%`))))
        .orderBy(desc(jobs.createdAt))
        .limit(5),
    );
    return rows.map((r) => ({ type: "Jobs", id: r.id, title: `#${r.number} ${r.customer}`, subtitle: `${r.title ?? ""} · ${r.status}`, href: `/jobs/${r.id}` }));
  },
  async (actor, q) => {
    if (!can(actor, "estimates.view")) return [];
    const num = /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
    if (!num) return [];
    const rows = await query(actor, null, (tx) =>
      tx.select({ id: estimates.id, number: estimates.number, title: estimates.title, status: estimates.status }).from(estimates).where(and(eq(estimates.organizationId, actor.organizationId), eq(estimates.number, num), isNull(estimates.deletedAt))).limit(3),
    );
    return rows.map((r) => ({ type: "Estimates", id: r.id, title: `Estimate #${r.number}`, subtitle: `${r.title ?? ""} · ${r.status}`, href: `/estimates/${r.id}` }));
  },
];

export function registerSearchProvider(p: Provider) {
  providers.push(p);
}

/** Global search across every module the actor can see. */
export async function globalSearch(actor: Actor, raw: string): Promise<SearchResult[]> {
  const q = raw.trim().slice(0, 80);
  if (q.length < 2) return [];
  const results = await Promise.all(providers.map((p) => p(actor, q).catch(() => [] as SearchResult[])));
  return results.flat().slice(0, 20);
}
