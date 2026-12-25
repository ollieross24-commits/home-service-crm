import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { outboundImports, outboundLists, outboundPeople, outboundProspects, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { timezoneForRegion } from "@/lib/outbound";
import { type ImportCounts, MAX_CELL, MAX_COLUMNS, MAX_ROWS, readImportRow, targetProblem, TARGETS, type ImportRow, type Target } from "@/lib/prospect-import";
import { assertCan, type Actor } from "../_core/actor";
import { assertTheirs, defineCommand } from "../_core/command";
import { invalid, notFound, precondition } from "../_core/errors";
import { addField, cleanTag, fieldsIn, PROSPECT_TABLES } from "./contacts";
import { PROSPECT_FILE } from "./files";
import { agencyQuery, assertAgency, assertList } from "./gate";
import { mailKey } from "./people";

/**
 * Bringing in somebody else's contact list. The browser reads the file and sends its rows in batches; what each column
 * means is settled once, at the start. Nothing here sends a message, starts a workflow or records consent: a list
 * somebody has isn't a yes from the people on it.
 */
const I = outboundImports;
const P = outboundProspects;
const E = outboundPeople;

const NONE: ImportCounts = { rows: 0, added: 0, people: 0, filled: 0, already: 0, unnamed: 0, stops: 0, phone: 0, email: 0, field: 0 };

const target = z.string().max(80).refine((t) => t === "" || TARGETS.some((x) => x.key === t) || /^field:[a-z0-9_]{1,40}$/.test(t) || /^new:\s*\S/.test(t), "Pick where that column goes");

export const startImport = defineCommand({
  name: "outbound.startImport",
  permission: "leads.create",
  input: z.object({
    name: z.string().trim().max(120).default(""),
    columns: z.array(target).min(1).max(MAX_COLUMNS),
    listId: z.union([z.uuid(), z.literal(""), z.null()]).default(null).transform((v) => v || null),
    /** A list made for these people. Wins over listId. */
    newList: z.string().trim().max(80).default(""),
    tags: z.array(z.string().transform(cleanTag)).max(20).default([]).transform((t) => [...new Set(t.filter(Boolean))]),
    fill: z.boolean().default(false),
    together: z.boolean().default(false),
  }),
  run: async ({ tx, actor }, { newList, ...v }) => {
    await assertAgency(tx, actor);
    await assertList(tx, actor, v.listId);
    // Filling in blanks changes prospects, which takes more than adding them.
    if (v.fill) assertCan(actor, "leads.edit");
    const problem = targetProblem(v.columns as Target[]);
    if (problem) throw invalid(problem, { columns: [problem] });
    const fields = await fieldsIn(tx, actor.organizationId);
    const columns: string[] = [];
    for (const c of v.columns) {
      if (c.startsWith("field:") && !fields.some((f) => `field:${f.key}` === c)) throw precondition("One of your own fields was removed while you were here. Open the import again.");
      if (!c.startsWith("new:")) columns.push(c);
      else {
        assertCan(actor, "leads.edit");
        columns.push(`field:${(await addField(tx, actor.organizationId, { label: c.slice(4).trim().slice(0, 60), type: "text", options: [] })).key}`);
      }
    }
    const [list] = newList ? await tx.insert(outboundLists).values({ organizationId: actor.organizationId, name: newList }).returning({ id: outboundLists.id }) : [];
    const [row] = await tx.insert(I).values({ organizationId: actor.organizationId, userId: actor.userId, ...v, name: v.name || "Pasted list", columns, listId: list?.id ?? v.listId, counts: NONE }).returning({ id: I.id, listId: I.listId });
    return row;
  },
});

async function lockImport(tx: Tx, organizationId: string, id: string) {
  const [i] = await tx.select().from(I).where(and(eq(I.id, id), eq(I.organizationId, organizationId))).for("update");
  if (!i) throw notFound("Import");
  return i;
}

type NewProspect = typeof P.$inferInsert & { id: string };
type NewPerson = typeof E.$inferInsert & { id: string };
/** A record the file may be talking about: one on file, or one this batch is about to add. */
type Known<T> = { row: T; fresh: boolean; patch: Partial<T> };
const change = <T extends object>(k: Known<T>, patch: Partial<T>) => {
  Object.assign(k.row, patch);
  if (!k.fresh) Object.assign(k.patch, patch);
};
const low = (s: string | null | undefined) => s?.trim().toLowerCase() ?? "";
const same = (a: string | null | undefined, b: string | null | undefined) => !low(a) || !low(b) || low(a) === low(b);
/** The blanks in `row` that `from` can fill. */
const blanks = <T extends object>(row: T, from: Partial<T>) => Object.fromEntries(Object.entries(from).filter(([k, v]) => v !== null && v !== undefined && v !== "" && (row[k as keyof T] ?? "") === "")) as Partial<T>;

export const importRows = defineCommand({
  name: "outbound.importRows",
  permission: "leads.create",
  input: z.object({ id: z.uuid(), /** How many rows came before these. */ from: z.number().int().min(0).max(MAX_ROWS), rows: z.array(z.array(z.string().max(MAX_CELL)).max(MAX_COLUMNS)).min(1).max(500) }),
  run: async ({ tx, actor }, v): Promise<ImportCounts> => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const imp = await lockImport(tx, org, v.id);
    if (imp.undoneAt) throw precondition("This import was undone. Start a new one.");
    // Somebody who may only add people can't use an import a manager started to change them.
    if (imp.fill) assertCan(actor, "leads.edit");
    // A batch that went through but whose answer got lost is sent again. It must not add anybody twice.
    const so = { ...NONE, ...imp.counts };
    if (v.from + v.rows.length <= so.rows) return so;
    if (v.from !== so.rows) throw precondition("Some rows are missing in between. Start the import again.");
    if (v.from + v.rows.length > MAX_ROWS) throw precondition(`One import can have up to ${MAX_ROWS.toLocaleString("en-CA")} rows.`);
    const fields = await fieldsIn(tx, org);
    const rows = v.rows.map((r) => readImportRow(imp.columns as Target[], r, fields));
    const n: ImportCounts = { ...NONE, rows: rows.length };

    const phones = [...new Set(rows.flatMap((r) => r.phone ?? []))];
    const mails = [...new Set(rows.flatMap((r) => (r.email ? mailKey(org, r.email).replaceAll("-", "") : [])))];
    const names = imp.together ? [...new Set(rows.flatMap((r) => (r.company ? [r.company, low(r.company)] : [])))] : [];
    const matched = phones.length || mails.length ? await tx.select().from(E).where(and(eq(E.organizationId, org), sql`(${phones.length ? inArray(E.phone, phones) : sql`false`} or ${mails.length ? inArray(sql`md5(${E.organizationId}::text || ':' || lower(${E.email}))`, mails) : sql`false`})`)) : [];
    const theirs = matched.map((e) => e.prospectId);
    const found = await tx.select().from(P).where(and(eq(P.organizationId, org), sql`(${phones.length ? inArray(P.phone, phones) : sql`false`} or ${mails.length ? inArray(sql`md5(${P.organizationId}::text || ':' || lower(${P.email}))`, mails) : sql`false`} or ${theirs.length ? inArray(P.id, theirs) : sql`false`} or ${names.length ? and(eq(P.importId, imp.id), sql`(${inArray(P.company, names)} or ${inArray(sql`lower(${P.company})`, names)})`) : sql`false`})`));

    // Somebody who only sees their own prospects doesn't fill in other people's. A stop in the file still counts for them.
    const seen = actor.ownProspectsOnly && found.length ? new Set((await tx.execute<{ id: string }>(sql`select app_prospects_of(${org}, ${actor.userId}) as id`)).map((r) => r.id)) : null;
    const hidden = new Set(seen ? found.flatMap((p) => (seen.has(p.id) ? [] : [p.id])) : []);

    const people = found.length ? await tx.select().from(E).where(and(eq(E.organizationId, org), inArray(E.prospectId, found.map((p) => p.id)))) : [];

    const prospects = new Map<string, Known<NewProspect>>(found.map((p) => [p.id, { row: { ...p }, fresh: false, patch: {} }]));
    const persons: Known<NewPerson>[] = people.map((e) => ({ row: { ...e }, fresh: false, patch: {} }));
    type Hit = { p: Known<NewProspect>; e: Known<NewPerson> | null };
    const byPhone = new Map<string, Hit>();
    const byMail = new Map<string, Hit>();
    const byName = new Map<string, Known<NewProspect>[]>();
    const size = new Map<string, number>();
    const learn = (h: Hit) => {
      const { phone, email } = h.e ? h.e.row : h.p.row;
      if (phone && !byPhone.has(phone)) byPhone.set(phone, h);
      if (email && !byMail.has(low(email))) byMail.set(low(email), h);
    };
    for (const p of prospects.values()) {
      learn({ p, e: null });
      if (p.row.importId === imp.id) byName.set(low(p.row.company), [...(byName.get(low(p.row.company)) ?? []), p]);
    }
    for (const e of persons) if (prospects.has(e.row.prospectId)) learn({ p: prospects.get(e.row.prospectId)!, e });
    for (const e of people) size.set(e.prospectId, (size.get(e.prospectId) ?? 0) + 1);
    /** Two people at one business can share its number. */
    const colleague = (h: Hit, r: ImportRow) =>
      imp.together && h.p.row.importId === imp.id && !!r.contactName && (size.get(h.p.row.id) ?? 0) < 50 && low(h.p.row.company) === low(r.company) && [h.p.row.contactName, ...persons.filter((e) => e.row.prospectId === h.p.row.id).map((e) => e.row.name)].every((x) => !!x && low(x) !== low(r.contactName));

    const tagged = (r: ImportRow, had: string[] = []) => [...new Set([...had, ...imp.tags, ...r.tags.map(cleanTag).filter(Boolean)])].slice(0, 50);
    const stops = (r: ImportRow) => ({ ...(r.dnc ? { dnc: true } : {}), ...(r.noEmail ? { dndEmail: true } : {}), ...(r.noText ? { dndSms: true } : {}) });
    const lost = (r: ImportRow) => (r.dnc ? { stage: "lost", lostReason: "Do not call", nextCallAt: null } : {});

    for (const r of rows) {
      for (const b of r.bad) n[b]++;
      const company = r.company ?? r.contactName;
      if (!company) {
        n.unnamed++;
        continue;
      }
      const hit = (r.phone && byPhone.get(r.phone)) || (r.email && byMail.get(r.email)) || null;
      if (hit && !colleague(hit, r)) {
        const who = hit.e ?? hit.p;
        // A stop in the file counts for whoever it's about, also when the rest of the row is left alone.
        const s = stops(r);
        const stopped = Object.keys(s).some((k) => !who.row[k as keyof typeof who.row]);
        if (stopped) {
          n.stops++;
          if (hit.e) change(hit.e, s);
          // Somebody you're already working with stays where they are in the pipeline.
          else change(hit.p, { ...s, ...(r.dnc ? { nextCallAt: null, ...(["new", "contacted"].includes(hit.p.row.stage ?? "new") ? lost(r) : {}) } : {}) });
        }
        let filled = false;
        if (imp.fill && !hidden.has(hit.p.row.id!)) {
          const p = hit.p.row;
          const custom = Object.fromEntries(Object.entries(r.custom).filter(([k]) => ((p.custom as Record<string, unknown>)?.[k] ?? "") === ""));
          const tags = tagged(r, p.tags ?? []);
          const set: Partial<NewProspect> = {
            ...blanks(p, { website: r.website, city: r.city, region: r.region, niche: r.niche, notes: r.notes, listId: imp.listId, timezone: timezoneForRegion(p.region ?? r.region) }),
            ...(Object.keys(custom).length ? { custom: { ...((p.custom as object) ?? {}), ...custom } } : {}),
            ...(tags.length > (p.tags?.length ?? 0) ? { tags } : {}),
          };
          // Their own number or address only goes on them, and only where nobody else has it.
          const mine = { title: r.title, phone: r.phone && !byPhone.has(r.phone) ? r.phone : null, email: r.email && !byMail.has(r.email) ? r.email : null };
          const isThem = same(hit.e ? hit.e.row.name : p.contactName, r.contactName);
          if (hit.e && isThem) {
            const e = blanks(hit.e.row, mine);
            filled = Object.keys(e).length > 0;
            change(hit.e, e);
          } else if (!hit.e && isThem) Object.assign(set, blanks(p, { contactName: r.contactName, ...mine }));
          if (Object.keys(set).length) filled = true;
          change(hit.p, set);
          learn(hit);
        }
        if (filled) n.filled++;
        else n.already++;
        continue;
      }
      const at = hit ? hit.p : imp.together && r.company ? byName.get(low(r.company))?.find((p) => same(p.row.city, r.city) && same(p.row.website, r.website) && (size.get(p.row.id) ?? 0) < 50) : undefined;
      if (at) {
        if (!r.contactName && !r.phone && !r.email) {
          n.already++;
          continue;
        }
        const e: Known<NewPerson> = { row: { id: randomUUID(), organizationId: org, prospectId: at.row.id, name: r.contactName ?? "No name", title: r.title, phone: r.phone, email: r.email, ...stops(r) }, fresh: true, patch: {} };
        persons.push(e);
        size.set(at.row.id, (size.get(at.row.id) ?? 0) + 1);
        learn({ p: at, e });
        n.people++;
        continue;
      }
      const p: Known<NewProspect> = {
        row: {
          id: randomUUID(), organizationId: org, importId: imp.id, listId: imp.listId, ownerId: actor.userId, company: company.slice(0, 160), contactName: r.contactName, title: r.title, phone: r.phone, email: r.email,
          website: r.website, city: r.city, region: r.region, timezone: timezoneForRegion(r.region), niche: r.niche, source: r.source ?? "CSV import", notes: r.notes, tags: tagged(r), custom: r.custom, ...stops(r), ...lost(r),
        },
        fresh: true,
        patch: {},
      };
      prospects.set(p.row.id, p);
      byName.set(low(company), [...(byName.get(low(company)) ?? []), p]);
      learn({ p, e: null });
      n.added++;
    }

    const add = [...prospects.values()].filter((p) => p.fresh).map((p) => p.row);
    if (add.length) await tx.insert(P).values(add);
    const addPeople = persons.filter((e) => e.fresh).map((e) => e.row);
    if (addPeople.length) await tx.insert(E).values(addPeople);
    for (const [id, p] of prospects) if (Object.keys(p.patch).length) await tx.update(P).set(p.patch).where(and(eq(P.id, id), eq(P.organizationId, org)));
    for (const e of persons) if (Object.keys(e.patch).length) await tx.update(E).set(e.patch).where(and(eq(E.id, e.row.id), eq(E.organizationId, org)));

    const counts = Object.fromEntries((Object.keys(NONE) as (keyof ImportCounts)[]).map((k) => [k, so[k] + n[k]])) as ImportCounts;
    await tx.update(I).set({ counts, rowsAt: sql`now()` }).where(eq(I.id, imp.id));
    return counts;
  },
});

const PART = 2000;

/**
 * Takes back the prospects an import added, some at a time: `next` is where to go on, null once it's done. Anybody
 * something happened with since stays: called, written to, changed, or given a deal, note, file, person or to-do.
 */
export const undoImport = defineCommand({
  name: "outbound.undoImport",
  permission: "leads.delete",
  input: z.object({ id: z.uuid(), after: z.uuid().nullish() }),
  run: async ({ tx, actor }, { id, after }): Promise<{ removed: number; next: string | null }> => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const imp = await lockImport(tx, org, id);
    if (imp.undoneAt) throw precondition("This import was already undone.");
    const part = await tx.select({ id: P.id, same: sql<boolean>`${P.updatedAt} = ${P.createdAt}` }).from(P).where(and(eq(P.organizationId, org), eq(P.importId, id), after ? gt(P.id, after) : undefined)).orderBy(asc(P.id)).limit(PART).for("update");
    const idle = new Set(part.filter((p) => p.same).map((p) => p.id));
    // One look per table. Asking all of them about each prospect in one query takes minutes for a long list.
    const ids = sql`any(string_to_array(${[...idle].join(",")}, ',')::uuid[])`;
    const looks = [
      ...PROSPECT_TABLES.filter((t) => t !== "outbound_people").map((t) => sql`select prospect_id as id from ${sql.identifier(t)} where organization_id = ${org} and prospect_id = ${ids}`),
      sql`select prospect_id as id from outbound_people where organization_id = ${org} and prospect_id = ${ids} and (created_at > (select rows_at from outbound_imports where id = ${id}) or updated_at > created_at)`,
      sql`select entity_id as id from tasks where organization_id = ${org} and entity_type = 'outbound_prospect' and entity_id = ${ids}`,
      sql`select entity_id as id from files where organization_id = ${org} and entity_type = ${PROSPECT_FILE} and deleted_at is null and entity_id = ${ids}`,
    ];
    if (idle.size) for (const q of looks) for (const r of await tx.execute<{ id: string }>(q)) idle.delete(r.id);
    await assertTheirs(tx, actor, [...idle], "Some of these belong to other people on your team now. Ask somebody who sees all prospects to undo it.");
    if (idle.size) await tx.delete(P).where(and(eq(P.organizationId, org), eq(P.importId, id), sql`${P.id} = any(string_to_array(${[...idle].join(",")}, ',')::uuid[])`));
    const removed = (imp.counts.removed ?? 0) + idle.size;
    const next = part.length === PART ? part.at(-1)!.id : null;
    await tx.update(I).set({ counts: { ...imp.counts, removed }, ...(next ? {} : { undoneAt: new Date() }) }).where(eq(I.id, id));
    return { removed, next };
  },
});

export type PastImport = { id: string; name: string; at: Date; who: string | null; list: string | null; counts: ImportCounts & { removed?: number }; undoneAt: Date | null };
export const listImports = (actor: Actor): Promise<PastImport[]> =>
  agencyQuery(actor, "leads.view", async (tx) =>
    (await tx.select({ i: I, who: user.name, list: outboundLists.name }).from(I).leftJoin(user, eq(user.id, I.userId)).leftJoin(outboundLists, eq(outboundLists.id, I.listId)).where(eq(I.organizationId, actor.organizationId)).orderBy(desc(I.createdAt)).limit(20)).map(({ i, who, list }) => ({ id: i.id, name: i.name, at: i.createdAt, who, list, counts: { ...NONE, ...i.counts }, undoneAt: i.undoneAt })),
  );
