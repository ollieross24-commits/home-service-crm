import "server-only";
import { sql } from "drizzle-orm";
import { query } from "../_core/command";
import { assertCan, type Actor } from "../_core/actor";
import type { Permission } from "@/server/auth/permissions";

export type ReportTable = { title: string; description: string; columns: { key: string; label: string; money?: boolean }[]; rows: Record<string, string | number | null>[] };
type Range = { from: string; to: string; fromIso: string; toIso: string };

type Def = { title: string; description: string; permission: Permission; run: (actor: Actor, r: Range, tz: string) => Promise<ReportTable["rows"]>; columns: ReportTable["columns"] };

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export const REPORTS: Record<string, Def> = {
  monthly_revenue: {
    title: "Monthly revenue",
    description: "Completed (jobs finished) and collected (payments received) revenue by month, before tax.",
    permission: "reports.view",
    columns: [
      { key: "month", label: "Month" },
      { key: "completed", label: "Completed revenue", money: true },
      { key: "collected", label: "Collected revenue", money: true },
      { key: "jobs", label: "Jobs completed" },
    ],
    run: (a, r, tz) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ month: string; completed: number; collected: number; jobs: number }>(sql`
          with m as (select to_char(gs, 'YYYY-MM') as month from generate_series(${r.from}::date, (${r.to}::date - 1), interval '1 month') gs),
          c as (select to_char(completed_at at time zone ${tz}, 'YYYY-MM') as month, sum(subtotal_cents - discount_cents) as v, count(*) as n from jobs
                where organization_id = ${a.organizationId} and status = 'completed' and deleted_at is null and completed_at >= ${r.fromIso} and completed_at < ${r.toIso} group by 1),
          p as (select to_char(p.received_at at time zone ${tz}, 'YYYY-MM') as month, sum(round(p.amount_cents::numeric * (i.subtotal_cents - i.discount_cents) / nullif(i.total_cents,0))) as v
                from payments p join invoices i on i.id = p.invoice_id where p.organization_id = ${a.organizationId} and p.status = 'succeeded' and p.received_at >= ${r.fromIso} and p.received_at < ${r.toIso} group by 1)
          select m.month, coalesce(c.v,0)::bigint as completed, coalesce(p.v,0)::bigint as collected, coalesce(c.n,0)::int as jobs from m left join c using (month) left join p using (month) order by m.month`);
        return rows.map((x) => ({ month: x.month, completed: num(x.completed), collected: num(x.collected), jobs: num(x.jobs) }));
      }),
  },
  top_customers: {
    title: "Top customers",
    description: "Customers ranked by completed revenue in the period.",
    permission: "reports.view",
    columns: [
      { key: "customer", label: "Customer" },
      { key: "jobs", label: "Jobs" },
      { key: "revenue", label: "Completed revenue", money: true },
      { key: "last", label: "Last job" },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ customer: string; jobs: number; revenue: number; last: string }>(sql`
          select c.display_name as customer, count(*)::int as jobs, sum(j.subtotal_cents - j.discount_cents)::bigint as revenue, max(j.completed_at)::date::text as last
          from jobs j join customers c on c.id = j.customer_id
          where j.organization_id = ${a.organizationId} and j.status = 'completed' and j.deleted_at is null and j.completed_at >= ${r.fromIso} and j.completed_at < ${r.toIso}
          group by c.id order by revenue desc limit 50`);
        return rows.map((x) => ({ customer: x.customer, jobs: num(x.jobs), revenue: num(x.revenue), last: x.last }));
      }),
  },
  crew_performance: {
    title: "Crew performance",
    description: "Jobs completed and revenue per person (revenue split evenly between people on a job).",
    permission: "reports.view",
    columns: [
      { key: "person", label: "Person" },
      { key: "jobs", label: "Jobs completed" },
      { key: "revenue", label: "Revenue credited", money: true },
      { key: "hours", label: "Scheduled hours" },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ person: string; jobs: number; revenue: number; hours: number }>(sql`
          select u.name as person, count(*)::int as jobs,
            sum((j.subtotal_cents - j.discount_cents)::numeric / nullif((select count(*) from job_assignments x where x.job_id = j.id and x.active),0))::bigint as revenue,
            round(sum(extract(epoch from (j.ends_at - j.starts_at)) / 3600)::numeric, 1) as hours
          from jobs j join job_assignments ja on ja.job_id = j.id and ja.active join "user" u on u.id = ja.user_id
          where j.organization_id = ${a.organizationId} and j.status = 'completed' and j.deleted_at is null and j.completed_at >= ${r.fromIso} and j.completed_at < ${r.toIso}
          group by u.id order by revenue desc`);
        return rows.map((x) => ({ person: x.person, jobs: num(x.jobs), revenue: num(x.revenue), hours: num(x.hours) }));
      }),
  },
  sales_performance: {
    title: "Sales performance",
    description: "Estimates created, sent and won by the person who created them.",
    permission: "reports.view",
    columns: [
      { key: "person", label: "Person" },
      { key: "created", label: "Estimates" },
      { key: "won", label: "Won" },
      { key: "winRate", label: "Win rate %" },
      { key: "wonValue", label: "Won value", money: true },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ person: string; created: number; won: number; decided: number; won_value: number }>(sql`
          select coalesce(u.name, 'Online / system') as person, count(*)::int as created,
            count(*) filter (where e.status in ('accepted','converted'))::int as won,
            count(*) filter (where e.status in ('accepted','converted','declined'))::int as decided,
            coalesce(sum(e.subtotal_cents - e.discount_cents) filter (where e.status in ('accepted','converted')),0)::bigint as won_value
          from estimates e left join "user" u on u.id = e.created_by
          where e.organization_id = ${a.organizationId} and e.deleted_at is null and e.created_at >= ${r.fromIso} and e.created_at < ${r.toIso}
          group by u.name order by won_value desc`);
        return rows.map((x) => ({ person: x.person, created: num(x.created), won: num(x.won), winRate: x.decided ? Math.round((num(x.won) / num(x.decided)) * 100) : 0, wonValue: num(x.won_value) }));
      }),
  },
  lead_sources: {
    title: "Lead sources",
    description: "Leads and customers gained per source, with conversion rate.",
    permission: "reports.view",
    columns: [
      { key: "source", label: "Source" },
      { key: "leads", label: "Leads" },
      { key: "converted", label: "Became customers" },
      { key: "rate", label: "Conversion %" },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ source: string; leads: number; converted: number }>(sql`
          select coalesce(s.name, 'Unknown') as source, count(*)::int as leads, count(l.customer_id)::int as converted
          from leads l left join lead_sources s on s.id = l.source_id
          where l.organization_id = ${a.organizationId} and l.deleted_at is null and l.created_at >= ${r.fromIso} and l.created_at < ${r.toIso}
          group by s.name order by leads desc`);
        return rows.map((x) => ({ source: x.source, leads: num(x.leads), converted: num(x.converted), rate: x.leads ? Math.round((num(x.converted) / num(x.leads)) * 100) : 0 }));
      }),
  },
  retention: {
    title: "Customer retention",
    description: "Customers served in the period, and how many had been served before (repeat customers).",
    permission: "reports.view",
    columns: [
      { key: "served", label: "Customers served" },
      { key: "repeat", label: "Repeat customers" },
      { key: "new", label: "New customers" },
      { key: "repeatRate", label: "Repeat %" },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const [x] = await tx.execute<{ served: number; repeat: number }>(sql`
          with served as (select distinct customer_id from jobs where organization_id = ${a.organizationId} and status = 'completed' and deleted_at is null and completed_at >= ${r.fromIso} and completed_at < ${r.toIso})
          select count(*)::int as served,
            count(*) filter (where exists (select 1 from jobs j where j.customer_id = served.customer_id and j.status = 'completed' and j.deleted_at is null and j.completed_at < ${r.fromIso}))::int as repeat
          from served`);
        return [{ served: num(x.served), repeat: num(x.repeat), new: num(x.served) - num(x.repeat), repeatRate: x.served ? Math.round((num(x.repeat) / num(x.served)) * 100) : 0 }];
      }),
  },
  expense_categories: {
    title: "Expenses by category",
    description: "Spending before tax, and the GST/HST paid, per category.",
    permission: "expenses.view",
    columns: [
      { key: "category", label: "Category" },
      { key: "count", label: "Expenses" },
      { key: "amount", label: "Amount", money: true },
      { key: "tax", label: "GST/HST paid", money: true },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ category: string; count: number; amount: number; tax: number }>(sql`
          select c.name as category, count(*)::int as count, sum(e.amount_cents)::bigint as amount, sum(e.tax_cents)::bigint as tax
          from expenses e join expense_categories c on c.id = e.category_id
          where e.organization_id = ${a.organizationId} and e.deleted_at is null and e.incurred_on >= ${r.from} and e.incurred_on < ${r.to}
          group by c.name order by amount desc`);
        return rows.map((x) => ({ category: x.category, count: num(x.count), amount: num(x.amount), tax: num(x.tax) }));
      }),
  },
  invoices: {
    title: "Invoices",
    description: "Every invoice issued in the period with amounts paid and outstanding.",
    permission: "invoices.view",
    columns: [
      { key: "number", label: "Invoice #" },
      { key: "customer", label: "Customer" },
      { key: "issued", label: "Issued" },
      { key: "status", label: "Status" },
      { key: "total", label: "Total", money: true },
      { key: "paid", label: "Paid", money: true },
      { key: "balance", label: "Balance", money: true },
    ],
    run: (a, r) =>
      query(a, null, async (tx) => {
        const rows = await tx.execute<{ number: number; customer: string; issued: string; status: string; total: number; paid: number }>(sql`
          select i.number, c.display_name as customer, i.issued_at::date::text as issued, i.status, i.total_cents as total, i.amount_paid_cents as paid
          from invoices i join customers c on c.id = i.customer_id
          where i.organization_id = ${a.organizationId} and i.issued_at >= ${r.fromIso} and i.issued_at < ${r.toIso} order by i.number`);
        return rows.map((x) => ({ number: num(x.number), customer: x.customer, issued: x.issued, status: x.status, total: num(x.total), paid: num(x.paid), balance: x.status === "void" ? 0 : num(x.total) - num(x.paid) }));
      }),
  },
};

export async function runReport(actor: Actor, key: string, range: Range, tz: string): Promise<ReportTable> {
  const def = REPORTS[key];
  if (!def) throw new Error("Unknown report");
  assertCan(actor, def.permission);
  return { title: def.title, description: def.description, columns: def.columns, rows: await def.run(actor, range, tz) };
}
