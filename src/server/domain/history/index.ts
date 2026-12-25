import "server-only";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { auditLogs as L, customers, invoices, leadStages, memberships, outboundLists, outboundProspects, outboundStages, roles, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import type { Permission } from "@/server/auth/permissions";
import { isIsoDay, shiftIsoDay } from "@/lib/dates";
import { ACTIONS, ATTACHED, EXPORTS, HISTORY_GROUPS, THINGS, idsToName, linesOf, nameOf, verbOf, type ExportKey, type HistoryAction, type HistoryGroup, type Line, type Names, type Row, type Verb } from "@/lib/change-history";
import { query } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { agencyEnabled } from "../outbound/gate";
import { canSellAccounts } from "../clients";

const PAGE = 40;

export type HistoryFilter = {
  /** A person's id, "auto" for what nobody on the team did, or "all". Empty: everything people did. */
  who?: string;
  kind?: string;
  action?: string;
  from?: string;
  to?: string;
  /** One record: "customers:<id>". */
  record?: string;
  /** Show what came before this moment, as the last page gave it. */
  before?: string;
};

export type HistoryEntry = {
  key: string;
  at: Date;
  who: string | null;
  verb: Verb;
  /** "customer" or "customers". */
  what: string;
  /** Which one, when it was one. */
  name: string;
  /** How many, when it was several at once. */
  count: number;
  /** A few of them by name, when it was several. */
  some: string[];
  href: string | null;
  record: string | null;
  lines: Line[];
};

const own = <T extends object>(o: T, k: string | undefined): k is Extract<keyof T, string> => k !== undefined && Object.hasOwn(o, k);
const list = (xs: string[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);

type Gate = { agency: boolean; platform: boolean };
type Kind = { group: HistoryGroup; needs: Permission; platform?: boolean };
/** Somebody reads about a thing here only if they may open the thing itself. */
const maySee = (actor: Actor, gate: Gate, k: Kind) => can(actor, k.needs) && (k.group !== "outbound" || gate.agency) && (!k.platform || gate.platform);
/** A job's entries hold its price. */
const mayRead = (actor: Actor, gate: Gate, table: string) => maySee(actor, gate, THINGS[table]) && (table !== "jobs" || can(actor, "jobs.view_prices"));

function recordOf(actor: Actor, gate: Gate, raw: string | undefined) {
  const [table, id] = (raw ?? "").split(":");
  return own(THINGS, table) && z.uuid().safeParse(id).success && mayRead(actor, gate, table) ? { table, id } : null;
}

async function namesFor(tx: Tx, actor: Actor, rows: { entityType: string; before: Row | null; after: Row | null }[], people: (string | null)[]): Promise<Names> {
  const want = new Map<string, Set<string>>();
  const add = (ref: string, id: string) => {
    if (z.uuid().safeParse(id).success) want.set(ref, (want.get(ref) ?? new Set()).add(id));
  };
  for (const p of people) if (p) add("user", p);
  for (const r of rows) for (const { ref, id } of idsToName(r.entityType, r.before, r.after)) add(ref, id);
  const names: Names = new Map();
  const org = actor.organizationId;
  const ids = (ref: string) => [...(want.get(ref) ?? [])];
  const put = (found: { id: string; name: string | null }[]) => found.forEach((f) => names.set(f.id, f.name ?? ""));
  if (ids("user").length) put(await tx.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids("user"))));
  if (ids("customer").length) {
    if (can(actor, "customers.view")) put(await tx.select({ id: customers.id, name: customers.displayName }).from(customers).where(and(eq(customers.organizationId, org), inArray(customers.id, ids("customer")))));
    else for (const id of ids("customer")) names.set(id, "a customer");
  }
  if (ids("prospect").length) put(await tx.select({ id: outboundProspects.id, name: outboundProspects.company }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, org), inArray(outboundProspects.id, ids("prospect")))));
  if (ids("invoice").length) put(await tx.select({ id: invoices.id, name: sql<string>`${invoices.number}::text` }).from(invoices).where(and(eq(invoices.organizationId, org), inArray(invoices.id, ids("invoice")))));
  if (ids("role").length) put(await tx.select({ id: roles.id, name: roles.name }).from(roles).where(and(eq(roles.organizationId, org), inArray(roles.id, ids("role")))));
  if (ids("leadStage").length) put(await tx.select({ id: leadStages.id, name: leadStages.name }).from(leadStages).where(and(eq(leadStages.organizationId, org), inArray(leadStages.id, ids("leadStage")))));
  if (ids("outboundStage").length) put(await tx.select({ id: outboundStages.id, name: outboundStages.name }).from(outboundStages).where(and(eq(outboundStages.organizationId, org), inArray(outboundStages.id, ids("outboundStage")))));
  if (ids("list").length) put(await tx.select({ id: outboundLists.id, name: outboundLists.name }).from(outboundLists).where(and(eq(outboundLists.organizationId, org), inArray(outboundLists.id, ids("list")))));
  return names;
}

/** What people did, newest first. Things done in one go, such as an import, read as one entry. */
export async function changeHistory(actor: Actor, f: HistoryFilter = {}) {
  assertCan(actor, "audit.view");
  const agency = await agencyEnabled(actor);
  const gate: Gate = { agency, platform: agency && (await canSellAccounts(actor)) };
  return query(actor, "audit.view", async (tx) => {
    const record = recordOf(actor, gate, f.record);
    // A link to one record that can't be shown shows nothing, not everything.
    const nothing = !!f.record && !record;
    const kind = own(HISTORY_GROUPS, f.kind) ? f.kind : null;
    const action = own(ACTIONS, f.action) ? f.action : null;
    const tables = Object.keys(THINGS).filter((t) => mayRead(actor, gate, t) && (!kind || THINGS[t].group === kind));
    const downloads = (Object.keys(EXPORTS) as ExportKey[]).filter((k) => maySee(actor, gate, EXPORTS[k]) && (!kind || EXPORTS[k].group === kind) && !(actor.ownProspectsOnly && EXPORTS[k].group === "outbound"));

    const rowsOf = tables.length ? sql`(${L.action} <> 'export' and ${L.entityType} in (${list(tables)}))` : sql`false`;
    const exportsOf = downloads.length ? sql`(${L.action} = 'export' and ${L.entityType} in (${list(downloads)}))` : sql`false`;
    const gone = sql`coalesce(${L.action} = 'delete' or (${L.action} = 'update' and (${sql.join(["deleted_at", "archived_at", "merged_into_id", "revoked_at", "deactivated_at"].map((k) => sql`(${L.after} ->> ${k} is not null and ${L.before} ->> ${k} is null)`), sql` or `)} or (${L.after} ->> 'archived' = 'true' and ${L.before} ->> 'archived' = 'false'))), false)`;
    const where: SQL[] = [eq(L.organizationId, actor.organizationId)];
    // A file, a note or a signature goes by what it's attached to.
    const attached = Object.keys(THINGS).filter((t) => THINGS[t].attached);
    const parents = Object.keys(ATTACHED).filter((k) => can(actor, ATTACHED[k]) && (agency || !/^(outbound_|prospect$)/.test(k)));
    where.push(sql`(${L.action} = 'export' or ${L.entityType} not in (${list(attached)}) or coalesce(${L.after}, ${L.before}) ->> 'entity_type' in (${list(["-", ...parents])}))`);
    if (nothing) where.push(sql`false`);
    else if (record) where.push(eq(L.entityType, record.table), eq(L.entityId, record.id), sql`${L.action} <> 'export'`);
    else where.push(sql`(${rowsOf} or ${exportsOf})`);
    const byAction: Record<HistoryAction, SQL> = { added: sql`${L.action} = 'insert'`, changed: sql`(${L.action} = 'update' and not ${gone})`, deleted: gone, exported: sql`${L.action} = 'export'` };
    if (action) where.push(byAction[action]);
    const who = z.uuid().safeParse(f.who).success ? f.who! : f.who === "auto" || f.who === "all" ? f.who : record ? "all" : "people";
    if (who === "auto") where.push(sql`${L.actorUserId} is null`);
    else if (who === "people") where.push(sql`${L.actorUserId} is not null`);
    else if (who !== "all") where.push(eq(L.actorUserId, who));
    const from = isIsoDay(f.from) ? f.from : null;
    const to = isIsoDay(f.to) ? f.to : null;
    if (from) where.push(sql`${L.createdAt} >= (${from}::text::timestamp at time zone ${actor.timezone})`);
    if (to) where.push(sql`${L.createdAt} < (${shiftIsoDay(to, 1)}::text::timestamp at time zone ${actor.timezone})`);
    if (f.before && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?$/.test(f.before) && !Number.isNaN(Date.parse(`${f.before.replace(" ", "T")}Z`))) where.push(sql`${L.createdAt} < (${f.before}::text::timestamp at time zone 'UTC')`);
    const all = and(...where)!;

    // Everything saved in one go has the same time, so a time is a page's unit: it's never cut in half.
    const times = await tx.execute<{ at: string }>(sql`select distinct on (${L.createdAt}) to_char(${L.createdAt} at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') as at from ${L} where ${all} order by ${L.createdAt} desc limit ${PAGE + 1}`);
    const page = times.slice(0, PAGE).map((t) => t.at);
    const next = times.length > PAGE ? page[page.length - 1] : null;
    type Group = { at: string; who: string | null; action: string; entity: string; things: number; ids: string[] };
    const groups = page.length
      ? await tx.execute<Group>(sql`
          select to_char(${L.createdAt} at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') as at, ${L.actorUserId} as who, ${L.action} as action, ${L.entityType} as entity,
            count(distinct coalesce(${L.entityId}, ${L.id}))::int as things, (array_agg(${L.id} order by ${L.seq}))[1:12] as ids
          from ${L} where ${all} and ${L.createdAt} in (${sql.join(page.map((at) => sql`(${at}::text::timestamp at time zone 'UTC')`), sql`, `)})
          group by ${L.createdAt}, ${L.actorUserId}, ${L.action}, ${L.entityType} order by ${L.createdAt} desc, min(${L.seq})`)
      : [];
    const wanted = groups.flatMap((g) => g.ids);
    const found = wanted.length ? await tx.select().from(L).where(and(eq(L.organizationId, actor.organizationId), inArray(L.id, wanted))).orderBy(asc(L.seq)) : [];
    const rows = new Map(found.map((r) => [r.id, { ...r, before: r.before as Row | null, after: r.after as Row | null }]));
    const names = await namesFor(tx, actor, [...rows.values()], groups.map((g) => g.who));
    const told = { tz: actor.timezone, currency: actor.currency, names };

    const entries: HistoryEntry[] = [];
    for (const g of groups) {
      const mine = g.ids.map((id) => rows.get(id)).filter((r) => !!r);
      if (!mine.length) continue;
      const at = new Date(`${g.at.slice(0, 23).replace(" ", "T")}Z`);
      const base = { key: `${g.at}|${g.who}|${g.action}|${g.entity}`, at, who: g.who ? (names.get(g.who) ?? "Somebody who left") : null };
      if (g.action === "export") {
        const after = mine[0].after ?? {};
        // A report is one thing, however many lines it has.
        const count = g.entity === "report" || g.entity === "t4" ? 1 : Number(after.count) || 0;
        entries.push({ ...base, verb: "downloaded", what: own(EXPORTS, g.entity) ? EXPORTS[g.entity][count === 1 ? "one" : "many"] : "list", name: typeof after.what === "string" ? after.what : "", count, some: [], href: null, record: null, lines: [] });
        continue;
      }
      if (!own(THINGS, g.entity)) continue;
      const thing = THINGS[g.entity];
      // Finishing touches in the same go as adding or deleting something aren't a change of their own.
      if (g.action === "update" && groups.some((o) => o !== g && o.at === g.at && o.entity === g.entity && o.action !== "update" && o.things >= g.things && (g.things > 1 || rows.get(o.ids[0])?.entityId === mine[0].entityId))) continue;
      const verbs = new Set(mine.map((r) => verbOf(g.action, r.before, r.after)));
      if (g.things > 1) {
        const some = [...new Map(mine.map((r) => [r.entityId, nameOf(g.entity, r.after ?? r.before, told)])).values()].filter(Boolean);
        entries.push({ ...base, verb: verbs.size === 1 ? [...verbs][0] : "changed", what: thing.many, name: "", count: g.things, some: [...new Set(some)].slice(0, 3), href: null, record: null, lines: [] });
        continue;
      }
      // Saved more than once in one go: from what it was at first to what it was in the end.
      const before = mine.some((r) => r.before) ? (Object.assign({}, ...mine.map((r) => r.before ?? {}).reverse()) as Row) : null;
      const after = mine.some((r) => r.after) ? (Object.assign({}, ...mine.map((r) => r.after ?? {})) as Row) : null;
      const row = { ...before, ...after };
      const verb = verbOf(g.action, before, after);
      const lines = linesOf(g.entity, g.action, before, after, told);
      const id = mine[0].entityId;
      const there = id && verb !== "deleted" && verb !== "merged";
      entries.push({ ...base, verb, what: thing.one, name: nameOf(g.entity, row, told), count: 1, some: [], href: there ? (thing.href?.(id, row) ?? null) : null, record: id ? `${g.entity}:${id}` : null, lines });
    }

    const team = await tx.select({ id: user.id, name: user.name }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).where(eq(memberships.organizationId, actor.organizationId)).orderBy(asc(user.name));
    const kinds = (Object.keys(HISTORY_GROUPS) as HistoryGroup[]).filter((k) => (k !== "outbound" || (agency && !actor.ownProspectsOnly)) && (Object.keys(THINGS).some((t) => THINGS[t].group === k && !THINGS[t].attached && mayRead(actor, gate, t)) || (Object.keys(EXPORTS) as ExportKey[]).some((x) => EXPORTS[x].group === k && maySee(actor, gate, EXPORTS[x]))));
    const about = record ? { what: THINGS[record.table].one, name: entries.find((e) => e.name)?.name ?? "" } : null;
    return { entries, next, team, kinds, about, filter: { who, kind, action, from, to, record: record ? f.record! : null } };
  });
}
