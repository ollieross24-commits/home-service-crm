import "server-only";
import { TZDate } from "@date-fns/tz";
import { addDays, format, startOfDay } from "date-fns";
import { sql, type SQL } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { showsForm, type Block, type PageForm } from "@/lib/landing-pages";
import { bucketsOf, type ReportDays } from "@/lib/outbound-reports";
import { DIRECT, OTHERS } from "@/lib/page-numbers";
import { can, type Actor } from "../_core/actor";
import { countingEverybody } from "../_core/command";
import { notFound } from "../_core/errors";
import { agencyQuery } from "./gate";

/** What a landing page or form brought in: visits, where they came from, and how far people got. Counts only, no people. */

const all = async <T extends Record<string, unknown>>(tx: Tx, q: SQL) => [...(await tx.execute<T>(q))];

export type Seen = { source: string; phone: boolean };
/** Anyone can put anything in a link, so after this many sources in a day the rest go together. */
const SOURCES_A_DAY = 40;

/** Adds one to a day's count for where somebody came from. */
export async function countSource(p: { id: string; organizationId: string; day: string }, seen: Seen, what: "views" | "starts") {
  const [views, starts] = what === "views" ? [1, 0] : [0, 1];
  const source = seen.source || DIRECT;
  await systemDb().execute(sql`
    insert into outbound_page_sources (organization_id, page_id, day, source, phone, views, starts)
    select ${p.organizationId}, ${p.id}, ${p.day}::date,
      case when exists (select 1 from outbound_page_sources x where x.page_id = ${p.id} and x.day = ${p.day}::date and x.source = ${source})
        or (select count(distinct x.source) from outbound_page_sources x where x.page_id = ${p.id} and x.day = ${p.day}::date) < ${SOURCES_A_DAY} then ${source} else ${OTHERS} end,
      ${seen.phone}, ${views}, ${starts}
    on conflict (page_id, day, source, phone) do update set views = outbound_page_sources.views + excluded.views, starts = outbound_page_sources.starts + excluded.starts`);
}

const MOST_ROWS = 12;
/** For the days asked, up to today, next to the same stretch before. */
export const pageNumbers = (actor: Actor, id: string, days: ReportDays) =>
  agencyQuery(actor, "leads.view", (tx) => countingEverybody(tx, actor, async () => {
    const org = actor.organizationId;
    const tz = actor.timezone;
    type Row = { id: string; name: string; slug: string; kind: "page" | "form"; live: boolean; blocks: Block[]; form: PageForm };
    const find = async (pid: string) => (await all<Row>(tx, sql`select id, name, slug, kind, live, blocks, form from outbound_pages where id = ${pid} and organization_id = ${org}`))[0];
    const page = await find(id);
    if (!page) throw notFound("Page");

    const tomorrow = addDays(startOfDay(new TZDate(Date.now(), tz)), 1);
    const d = (x: Date) => format(x, "yyyy-MM-dd");
    const [from, before, end] = [d(addDays(tomorrow, -days)), d(addDays(tomorrow, -2 * days)), d(tomorrow)];
    const day = sql`to_char(s.created_at at time zone ${tz}, 'YYYY-MM-DD')`;

    const visits = await all<{ day: string; n: number }>(tx, sql`select v.day::text as day, v.views as n from outbound_page_days v where v.organization_id = ${org} and v.page_id = ${id} and v.day >= ${before}::date`);
    const filled = await all<{ day: string; n: number }>(tx, sql`select ${day} as day, count(*)::int as n from outbound_submissions s where s.organization_id = ${org} and s.page_id = ${id} and ${day} >= ${before} group by 1`);
    const sum = (rows: { day: string; n: number }[], a: string, b: string) => rows.reduce((t, r) => (r.day >= a && r.day < b ? t + r.n : t), 0);
    const total = (a: string, b: string) => ({ visits: sum(visits, a, b), filled: sum(filled, a, b) });

    const came = await all<{ source: string; phone: boolean; views: number; starts: number }>(tx, sql`select x.source, x.phone, sum(x.views)::int as views, sum(x.starts)::int as starts from outbound_page_sources x where x.organization_id = ${org} and x.page_id = ${id} and x.day >= ${from}::date group by 1, 2`);
    const sent = await all<{ source: string; phone: boolean | null; n: number }>(tx, sql`select coalesce(s.via, ${DIRECT}) as source, s.phone, count(*)::int as n from outbound_submissions s where s.organization_id = ${org} and s.page_id = ${id} and ${day} >= ${from} group by 1, 2`);
    const rows = [...new Set([...came, ...sent].map((x) => x.source))]
      .map((name) => ({ name, visits: came.reduce((n, x) => (x.source === name ? n + x.views : n), 0), filled: sent.reduce((n, x) => (x.source === name ? n + x.n : n), 0) }))
      .filter((r) => r.visits || r.filled)
      .sort((a, b) => b.visits - a.visits || b.filled - a.filled || a.name.localeCompare(b.name));
    const rest = rows.slice(MOST_ROWS);
    const sources = rest.length > 1 ? [...rows.slice(0, MOST_ROWS), { name: `${rest.length} others`, visits: rest.reduce((n, r) => n + r.visits, 0), filled: rest.reduce((n, r) => n + r.filled, 0) }] : rows;
    const on = (phone: boolean) => ({ visits: came.reduce((n, x) => (x.phone === phone ? n + x.views : n), 0), filled: sent.reduce((n, x) => (x.phone === phone ? n + x.n : n), 0) });

    // What became of everyone who filled it in, from that moment on. A client counts as met, however they were won.
    const [after] = await all<{ met: number; won: number; monthly: number }>(tx, sql`
      with w as (select s.prospect_id as id, min(s.created_at) as at from outbound_submissions s where s.organization_id = ${org} and s.page_id = ${id} and s.prospect_id is not null and ${day} >= ${from} group by 1),
      q as (select w.id,
          (select count(*) from outbound_deals d where d.organization_id = ${org} and d.prospect_id = w.id and d.status = 'won' and d.closed_at >= w.at) > 0 as won,
          (select coalesce(sum(d.monthly_cents), 0) from outbound_deals d where d.organization_id = ${org} and d.prospect_id = w.id and d.status = 'won' and d.closed_at >= w.at) as monthly,
          exists (select 1 from outbound_bookings b where b.organization_id = ${org} and b.prospect_id = w.id and b.created_at >= w.at and b.status not in ('blocked', 'held', 'lapsed'))
            or exists (select 1 from outbound_calls c where c.organization_id = ${org} and c.prospect_id = w.id and c.created_at >= w.at and c.outcome = 'meeting') as met
        from w)
      select count(*) filter (where met or won)::int as met, count(*) filter (where won)::int as won, coalesce(sum(monthly), 0)::float8 as monthly from q`);

    // The pages people are sent on to after the form, one after the other.
    const next: { id: string; name: string; live: boolean; visits: number; filled: number | null }[] = [];
    for (let at = page; at.form.after === "page" && at.form.nextPageId && next.length < 5; ) {
      const p = await find(at.form.nextPageId);
      if (!p || p.id === id || next.some((x) => x.id === p.id)) break;
      const [n] = await all<{ visits: number; filled: number }>(tx, sql`select (select coalesce(sum(v.views), 0)::int from outbound_page_days v where v.page_id = ${p.id} and v.day >= ${from}::date) as visits, (select count(*)::int from outbound_submissions s where s.page_id = ${p.id} and ${day} >= ${from}) as filled`);
      next.push({ id: p.id, name: p.name, live: p.live, visits: n.visits, filled: p.kind === "form" || showsForm(p.blocks) ? n.filled : null });
      at = p;
    }

    const results = await all<{ name: string; n: number }>(tx, sql`select s.result as name, count(*)::int as n from outbound_submissions s where s.organization_id = ${org} and s.page_id = ${id} and s.result is not null and ${day} >= ${from} group by 1 order by 2 desc, 1 limit 12`);

    const hasForm = page.kind === "form" || showsForm(page.blocks);
    const now = total(from, end);
    return {
      page: { id: page.id, name: page.name, slug: page.slug, kind: page.kind, live: page.live, hasForm },
      now, before: total(before, from),
      buckets: bucketsOf(from, days).map((b) => ({ key: b.from, to: b.to, ...total(b.from, b.to) })),
      steps: { started: Math.max(came.reduce((n, x) => n + x.starts, 0), now.filled), met: after.met, won: after.won, monthly: can(actor, "reports.view") ? Number(after.monthly) : null },
      sources, phone: on(true), computer: on(false), next, results,
    };
  }));
export type PageNumbers = Awaited<ReturnType<typeof pageNumbers>>;
