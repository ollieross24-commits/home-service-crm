import "server-only";
import { TASK_EVERY_KEYS } from "@/lib/repeats";
import { markTask, repeatFrom, stopTask } from "../notes/repeat";
import { noteExport } from "../history/exports";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { conversationNotes, conversations, memberships, outboundActivity, outboundCalls, outboundDeals, outboundFields, outboundLists, outboundNotes, outboundProposals, outboundProspects, outboundViews, tasks, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { defineCommand } from "../_core/command";
import { assertCan, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { optText, uuidOrNull } from "../_core/schemas";
import { STAGES } from "@/lib/outbound";
import { CONSENT_BASES, CONSENT_INFO, prospectRules, type ConsentBasis, type ProspectRule } from "@/lib/outbound-filters";
import { toCsv } from "@/lib/csv";
import { slugify } from "@/lib/utils";
import { agencyQuery, assertAgency, assertList, assertMember, detailsChanged, getProspect, recordActivity, type Emit, type Prospect } from "./gate";
import { insertDeal } from "./deals";
import { moveFiles } from "./files";
import { assertMayGive, assertTeam, dealOut, giveTo } from "./sharing";
import { mergeContacts, peopleOf, personLine } from "./people";
import { teamThatSees } from "./seen-by";
import { alertMentioned } from "../notifications/mentions";

/** Contacts: own fields, tags, smart lists, bulk changes, notes, to-dos, duplicates and the timeline. */

const P = outboundProspects;

// ---- Filters ----

const TEXT = { niche: P.niche, city: P.city, region: P.region, source: P.source, company: P.company, title: P.title, email: P.email, phone: P.phone, website: P.website } as const;
const CHOICE = { stage: P.stage, listId: P.listId, ownerId: P.ownerId, lastOutcome: P.lastOutcome, consentBasis: P.consentBasis } as const;
const NUMBER = { score: P.score, attempts: P.attempts } as const;
const DATE = { lastCalledAt: P.lastCalledAt, createdAt: P.createdAt } as const;

const like = (v: string) => `%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const hasOpenDeal = sql`exists (select 1 from outbound_deals d where d.prospect_id = "outbound_prospects"."id" and d.status = 'open')`;

const emailFails = sql`(exists (select 1 from mail_domains d where d.domain = split_part(lower("outbound_prospects"."email"), '@', 2) and not d.ok) or exists (select 1 from email_problems b where b.organization_id = "outbound_prospects"."organization_id" and b.address = lower("outbound_prospects"."email") and b.cleared_at is null))`;

/** One rule as SQL. A rule that makes no sense matches nobody, so a typo can never widen a bulk change. */
export function ruleSql(r: ProspectRule): SQL {
  const NONE = sql`false`;
  const needs = !["empty", "filled", "yes", "no"].includes(r.op);
  if (needs && !r.value) return NONE;
  const text = (col: SQL | (typeof TEXT)[keyof typeof TEXT]): SQL => {
    if (r.op === "contains") return sql`${col} ilike ${like(r.value)}`;
    if (r.op === "is") return sql`lower(${col}) = ${r.value.toLowerCase()}`;
    if (r.op === "not") return sql`lower(${col}) is distinct from ${r.value.toLowerCase()}`;
    if (r.op === "empty") return sql`coalesce(${col}, '') = ''`;
    if (r.op === "filled") return sql`coalesce(${col}, '') <> ''`;
    return NONE;
  };
  const num = (col: SQL | (typeof NUMBER)[keyof typeof NUMBER]): SQL => {
    const n = Number(r.value);
    if (!Number.isFinite(n)) return NONE;
    return r.op === "gte" ? sql`${col} >= ${n}::numeric` : r.op === "lte" ? sql`${col} <= ${n}::numeric` : r.op === "is" ? sql`${col} = ${n}::numeric` : NONE;
  };
  if (r.field.startsWith("custom.")) {
    const v = sql`(${P.custom} ->> ${r.field.slice(7)})`;
    if (r.op === "yes") return sql`${v} = 'true'`;
    if (r.op === "no") return sql`coalesce(${v}, 'false') <> 'true'`;
    if (r.op === "gte" || r.op === "lte") return num(sql`(case when ${v} ~ '^-?[0-9]{1,15}(\\.[0-9]+)?$' then ${v}::numeric end)`);
    return text(v);
  }
  if (r.field in TEXT) {
    const col = TEXT[r.field as keyof typeof TEXT];
    if (r.field === "phone" && r.value) return sql`${col} like ${like(r.value.replace(/\D/g, "") || "none")}`;
    return text(col);
  }
  if (r.field in CHOICE) {
    const col = CHOICE[r.field as keyof typeof CHOICE];
    if (r.op === "is") return sql`${col}::text = ${r.value}`;
    if (r.op === "not") return sql`${col}::text is distinct from ${r.value}`;
    return r.op === "empty" ? sql`${col} is null` : r.op === "filled" ? sql`${col} is not null` : NONE;
  }
  if (r.field === "tags") return r.op === "has" ? sql`${r.value} = any(${P.tags})` : r.op === "lacks" ? sql`not (${r.value} = any(${P.tags}))` : r.op === "empty" ? sql`cardinality(${P.tags}) = 0` : NONE;
  if (r.field in NUMBER) return num(NUMBER[r.field as keyof typeof NUMBER]);
  if (r.field in DATE) {
    const col = DATE[r.field as keyof typeof DATE];
    if (r.op === "empty") return sql`${col} is null`;
    const days = Number(r.value);
    if (!Number.isInteger(days) || days < 0 || days > 3650) return NONE;
    const at = new Date(Date.now() - days * 86_400_000).toISOString();
    return r.op === "within" ? sql`${col} >= ${at}` : r.op === "before" ? sql`${col} < ${at}` : NONE;
  }
  if (r.field === "openDeal") return r.op === "yes" ? hasOpenDeal : r.op === "no" ? sql`not ${hasOpenDeal}` : NONE;
  if (r.field === "emailFails") return r.op === "yes" ? emailFails : r.op === "no" ? sql`not ${emailFails}` : NONE;
  if (r.field === "waiting") return r.op === "yes" ? sql`${P.waitingSince} is not null` : r.op === "no" ? sql`${P.waitingSince} is null` : NONE;
  if (r.field === "dnc") return r.op === "yes" ? sql`${P.dnc}` : r.op === "no" ? sql`not ${P.dnc}` : NONE;
  return NONE;
}

export type Audience = { q?: string; stage?: string; listId?: string; rules?: ProspectRule[] };

export function audienceSql(organizationId: string, f: Audience): SQL {
  const conds: SQL[] = [eq(P.organizationId, organizationId)];
  if (f.stage && (STAGES as readonly string[]).includes(f.stage)) conds.push(eq(P.stage, f.stage));
  if (f.listId && z.uuid().safeParse(f.listId).success) conds.push(eq(P.listId, f.listId));
  const q = f.q?.trim();
  if (q) {
    const l = like(q);
    const digits = q.replace(/\D/g, "");
    conds.push(or(sql`${P.company} ilike ${l}`, sql`${P.contactName} ilike ${l}`, sql`${P.city} ilike ${l}`, sql`${P.email} ilike ${l}`, digits.length >= 4 ? sql`${P.phone} like ${`%${digits}%`}` : sql`false`,
      sql`exists (select 1 from outbound_people e where e.prospect_id = ${P.id} and e.organization_id = ${organizationId} and (e.name ilike ${l} or e.email ilike ${l} or ${digits.length >= 4 ? sql`e.phone like ${`%${digits}%`}` : sql`false`}))`)!);
  }
  for (const r of f.rules ?? []) conds.push(ruleSql(r));
  return and(...conds)!;
}

// ---- Smart lists ----

export const listViews = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const views = await tx.select().from(outboundViews).where(eq(outboundViews.organizationId, actor.organizationId)).orderBy(asc(outboundViews.sortOrder), asc(outboundViews.createdAt)).limit(40);
    const out: { id: string; name: string; rules: ProspectRule[]; count: number }[] = [];
    for (const v of views) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(P).where(audienceSql(actor.organizationId, { rules: v.rules }));
      out.push({ id: v.id, name: v.name, rules: v.rules, count: n });
    }
    return out;
  });

export const saveView = defineCommand({
  name: "outbound.saveView",
  permission: "leads.edit",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1, "Name the smart list").max(60), rules: prospectRules.min(1, "Add at least one filter") }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (v.id) {
      const res = await tx.update(outboundViews).set({ name: v.name, rules: v.rules }).where(and(eq(outboundViews.id, v.id), eq(outboundViews.organizationId, actor.organizationId))).returning({ id: outboundViews.id });
      if (!res.length) throw notFound("Smart list");
      return res[0];
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboundViews).where(eq(outboundViews.organizationId, actor.organizationId));
    if (n >= 40) throw precondition("You have 40 smart lists. Delete one first.");
    const [row] = await tx.insert(outboundViews).values({ organizationId: actor.organizationId, name: v.name, rules: v.rules, sortOrder: n, createdBy: actor.userId }).returning({ id: outboundViews.id });
    return row;
  },
});

export const deleteView = defineCommand({
  name: "outbound.deleteView",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.delete(outboundViews).where(and(eq(outboundViews.id, id), eq(outboundViews.organizationId, actor.organizationId)));
  },
});

// ---- Own fields ----

export const FIELD_TYPES = ["text", "number", "date", "select", "checkbox"] as const;

export const fieldsIn = (tx: Tx, organizationId: string) =>
  tx.select({ id: outboundFields.id, key: outboundFields.key, label: outboundFields.label, type: outboundFields.type, options: outboundFields.options }).from(outboundFields).where(and(eq(outboundFields.organizationId, organizationId), eq(outboundFields.archived, false))).orderBy(asc(outboundFields.sortOrder), asc(outboundFields.createdAt));
export type OutboundField = Awaited<ReturnType<typeof fieldsIn>>[number];

export const listFields = (actor: Actor) => agencyQuery(actor, "leads.view", (tx) => fieldsIn(tx, actor.organizationId));

/** Makes one of the business's own fields and gives back its key, which never changes after. */
export async function addField(tx: Tx, organizationId: string, v: { label: string; type: (typeof FIELD_TYPES)[number]; options: string[] }) {
  const taken = new Set((await tx.select({ key: outboundFields.key }).from(outboundFields).where(eq(outboundFields.organizationId, organizationId))).map((r) => r.key));
  if (taken.size >= 60) throw precondition("You have 60 fields. Remove one first.");
  const base = slugify(v.label).replace(/-/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 32) || "field";
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  const [row] = await tx.insert(outboundFields).values({ organizationId, key, label: v.label, type: v.type, options: v.type === "select" ? v.options : [], sortOrder: taken.size }).returning({ id: outboundFields.id, key: outboundFields.key });
  return row;
}

export const saveField = defineCommand({
  name: "outbound.saveField",
  permission: "leads.edit",
  input: z.object({ id: z.uuid().optional(), label: z.string().trim().min(1, "Name the field").max(60), type: z.enum(FIELD_TYPES), options: z.array(z.string().trim().min(1).max(60)).max(40).default([]) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    if (v.type === "select" && !v.options.length) throw invalid("Add at least one choice", { options: ["Add at least one choice"] });
    if (v.id) {
      // The type is fixed once made: answers already saved would stop making sense.
      const res = await tx.update(outboundFields).set({ label: v.label, options: v.options }).where(and(eq(outboundFields.id, v.id), eq(outboundFields.organizationId, actor.organizationId))).returning({ id: outboundFields.id });
      if (!res.length) throw notFound("Field");
      return res[0];
    }
    return { id: (await addField(tx, actor.organizationId, v)).id };
  },
});

export const archiveField = defineCommand({
  name: "outbound.archiveField",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.update(outboundFields).set({ archived: true }).where(and(eq(outboundFields.id, id), eq(outboundFields.organizationId, actor.organizationId)));
  },
});

/** Keeps only known fields, in the right shape. Blank clears a value. Values already saved for other fields stay. */
export async function mergeCustom(tx: Tx, organizationId: string, current: Record<string, unknown>, given: Record<string, unknown>) {
  const out = { ...current };
  const errors: Record<string, string[]> = {};
  for (const f of await fieldsIn(tx, organizationId)) {
    if (!(f.key in given)) continue;
    const raw = given[f.key];
    const s = String(raw ?? "").trim();
    if (f.type === "checkbox") out[f.key] = raw === true || s === "true" || s === "on";
    else if (!s) delete out[f.key];
    else if (f.type === "number") {
      if (Number.isFinite(Number(s))) out[f.key] = Number(s);
      else errors[f.key] = ["Enter a number"];
    } else if (f.type === "date") {
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) out[f.key] = s;
      else errors[f.key] = ["Enter a date"];
    } else if (f.type === "select") {
      if (f.options.includes(s)) out[f.key] = s;
      else errors[f.key] = ["Choose one of the options"];
    } else out[f.key] = s.slice(0, 1000);
  }
  if (Object.keys(errors).length) throw invalid("Please check the highlighted fields.", errors);
  return out;
}

export const saveCustom = defineCommand({
  name: "outbound.saveCustom",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), values: z.record(z.string().max(40), z.union([z.string(), z.number(), z.boolean(), z.null()])) }),
  run: async ({ tx, actor, emit }, v) => {
    await assertAgency(tx, actor);
    const p = await getProspect(tx, actor, v.id);
    const custom = await mergeCustom(tx, actor.organizationId, p.custom, v.values);
    await tx.update(P).set({ custom }).where(eq(P.id, p.id));
    await detailsChanged({ emit }, p.id, p, { custom });
  },
});

// ---- Tags, consent, owner ----

export const cleanTag = (t: string) => t.trim().replace(/\s+/g, " ").replace(/,/g, "").slice(0, 40);
const tagInput = z.string().transform(cleanTag).refine((t) => t.length > 0, "Type a tag");

export const tagsIn = async (tx: Tx, organizationId: string) =>
  (await tx.execute<{ tag: string; n: number }>(sql`select t as tag, count(*)::int as n from outbound_prospects p, unnest(p.tags) t where p.organization_id = ${organizationId} group by t order by n desc, t limit 200`)).map((r) => ({ tag: r.tag, count: Number(r.n) }));

export const listTags = (actor: Actor) => agencyQuery(actor, "leads.view", (tx) => tagsIn(tx, actor.organizationId));

/** Adds to a prospect's score, or takes off below zero. Workflows can wait for it to reach a number. */
export async function changeScore(ctx: Parameters<typeof changeTags>[0], prospectId: string, by: number): Promise<number> {
  const [r] = await ctx.tx.update(P).set({ score: sql`${P.score} + ${by}` }).where(and(eq(P.id, prospectId), eq(P.organizationId, ctx.actor.organizationId))).returning({ score: P.score });
  if (!r) throw notFound("Prospect");
  if (by) await ctx.emit({ type: "outbound.score_changed", entityType: "outbound_prospect", entityId: prospectId, payload: { prospectId, from: r.score - by, to: r.score } });
  return r.score;
}

export async function changeTags(ctx: { tx: Tx; actor: Pick<Actor, "organizationId" | "userId">; emit: Emit }, p: Pick<Prospect, "id" | "tags">, add: string[], remove: string[] = []) {
  const added = [...new Set(add)].filter((t) => !p.tags.includes(t));
  const removed = remove.filter((t) => p.tags.includes(t));
  if (!added.length && !removed.length) return;
  const tags = [...p.tags.filter((t) => !removed.includes(t)), ...added];
  if (tags.length > 50) throw precondition("A prospect can have up to 50 tags.");
  await ctx.tx.update(P).set({ tags }).where(eq(P.id, p.id));
  await recordActivity(ctx.tx, ctx.actor, p.id, { kind: "tag", title: [added.length ? `Tagged ${added.join(", ")}` : null, removed.length ? `Removed ${removed.join(", ")}` : null].filter(Boolean).join(". ") });
  for (const tag of added) await ctx.emit({ type: "outbound.tag_added", entityType: "outbound_prospect", entityId: p.id, payload: { prospectId: p.id, tag } });
  for (const tag of removed) await ctx.emit({ type: "outbound.tag_removed", entityType: "outbound_prospect", entityId: p.id, payload: { prospectId: p.id, tag } });
}

export const setTags = defineCommand({
  name: "outbound.setTags",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), add: z.array(tagInput).max(20).default([]), remove: z.array(z.string()).max(50).default([]) }),
  run: async (ctx, v) => {
    await assertAgency(ctx.tx, ctx.actor);
    await changeTags(ctx, await getProspect(ctx.tx, ctx.actor, v.id), v.add, v.remove);
  },
});

/** Records why this person may be sent marketing, and which channels they've asked you not to use. */
export const setConsent = defineCommand({
  name: "outbound.setConsent",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), basis: z.union([z.enum(CONSENT_BASES), z.literal(""), z.null()]).transform((v) => v || null), note: optText(500), at: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()]).optional().transform((v) => v || null), dndEmail: z.boolean(), dndSms: z.boolean() }),
  run: async ({ tx, actor, emit }, v) => {
    await assertAgency(tx, actor);
    const p = await getProspect(tx, actor, v.id);
    if (v.basis && !v.note) throw invalid("Say how you know, in case you're ever asked to prove it", { note: ["Say how you know, in case you're ever asked to prove it"] });
    const at = v.basis ? (v.at ? new Date(`${v.at}T12:00:00Z`) : p.consentAt ?? new Date()) : null;
    if (at && at.getTime() > Date.now() + 86_400_000) throw invalid("That date is in the future", { at: ["That date is in the future"] });
    await tx.update(P).set({ consentBasis: v.basis, consentNote: v.basis ? v.note : null, consentAt: at, dndEmail: v.dndEmail, dndSms: v.dndSms }).where(eq(P.id, p.id));
    for (const [channel, off, before] of [["email", v.dndEmail, p.dndEmail], ["sms", v.dndSms, p.dndSms]] as const) if (off && !before) await emit({ type: "outbound.stopped", entityType: "outbound_prospect", entityId: p.id, payload: { prospectId: p.id, channel } });
    const was = `${p.consentBasis}|${p.dndEmail}|${p.dndSms}`;
    if (was !== `${v.basis}|${v.dndEmail}|${v.dndSms}`) await recordActivity(tx, actor, p.id, { kind: "consent", title: v.basis ? `Consent: ${CONSENT_INFO[v.basis as ConsentBasis].label}` : "Consent cleared", detail: [v.note, v.dndEmail ? "No emails" : null, v.dndSms ? "No texts" : null].filter(Boolean).join(". ") || null });
  },
});

export const listOwners = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) => tx.select({ id: user.id, name: user.name }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active"))).orderBy(asc(user.name)));

// ---- Bulk changes ----

export const audienceInput = z.object({ q: z.string().max(200).optional(), stage: z.string().max(20).optional(), listId: z.string().max(40).optional(), rules: prospectRules.default([]) });
export const targetInput = z.object({ ids: z.array(z.uuid()).max(500).optional(), audience: audienceInput.optional() }).refine((t) => t.ids?.length || t.audience, "Choose who this is for");
export type Target = z.input<typeof targetInput>;
export const BULK_MAX = 5000;

/** The prospects a bulk change is about: the ticked ones, or everyone matching the filters. */
export async function targetIds(tx: Tx, actor: Pick<Actor, "organizationId" | "userId" | "ownProspectsOnly">, t: z.output<typeof targetInput>): Promise<string[]> {
  const org = actor.organizationId;
  const where = t.ids?.length ? and(eq(P.organizationId, org), inArray(P.id, t.ids))! : audienceSql(org, t.audience!);
  const theirs = actor.ownProspectsOnly ? sql`${P.id} in (select app_prospects_of(${org}, ${actor.userId}))` : undefined;
  const rows = await tx.select({ id: P.id }).from(P).where(and(where, theirs)).orderBy(asc(P.createdAt)).limit(BULK_MAX + 1);
  if (rows.length > BULK_MAX) throw precondition(`That's more than ${BULK_MAX.toLocaleString("en")} prospects. Narrow the filter and do it in parts.`);
  return rows.map((r) => r.id);
}

const bulkChange = z.discriminatedUnion("do", [
  z.object({ do: z.literal("tag"), tag: tagInput }),
  z.object({ do: z.literal("untag"), tag: z.string().min(1) }),
  z.object({ do: z.literal("list"), listId: uuidOrNull }),
  z.object({ do: z.literal("owner"), ownerId: uuidOrNull }),
  z.object({ do: z.literal("share"), userIds: z.array(z.uuid()).max(50) }),
  z.object({ do: z.literal("dnc") }),
  z.object({ do: z.literal("deal"), pipelineId: z.uuid(), stageId: z.uuid() }),
  z.object({ do: z.literal("delete") }),
]);
export type BulkChange = z.input<typeof bulkChange>;

export const bulkUpdate = defineCommand({
  name: "outbound.bulk",
  permission: "leads.edit",
  input: z.object({ target: targetInput, change: bulkChange }),
  run: async (ctx, { target, change: c }) => {
    const { tx, actor } = ctx;
    await assertAgency(tx, actor);
    if (c.do === "list") await assertList(tx, actor, c.listId);
    if (c.do === "owner") {
      await assertMember(tx, actor, c.ownerId);
      assertMayGive(actor, c.ownerId ?? null);
    }
    if (c.do === "share") assertMayGive(actor, undefined);
    const team = c.do === "share" ? await assertTeam(tx, actor, c.userIds) : [];
    if (c.do === "delete") assertCan(actor, "leads.delete");
    const ids = await targetIds(tx, actor, target);
    if (c.do === "deal" && ids.length > 500) throw precondition("Add deals for up to 500 prospects at a time.");
    let changed = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const where = and(eq(P.organizationId, actor.organizationId), inArray(P.id, ids.slice(i, i + 500)));
      if (c.do === "tag" || c.do === "untag") {
        const rows = await tx.select({ id: P.id, tags: P.tags }).from(P).where(and(where, c.do === "tag" ? sql`not (${c.tag} = any(${P.tags}))` : sql`${c.tag} = any(${P.tags})`));
        for (const r of rows) await changeTags(ctx, r, c.do === "tag" ? [c.tag] : [], c.do === "untag" ? [c.tag] : []);
        changed += rows.length;
      } else if (c.do === "deal") {
        const rows = await tx.select({ id: P.id }).from(P).where(and(where, sql`not ${hasOpenDeal}`));
        for (const r of rows) await insertDeal(ctx, { prospectId: r.id, pipelineId: c.pipelineId, stageId: c.stageId });
        changed += rows.length;
      } else if (c.do === "owner") {
        changed += await giveTo(tx, actor.organizationId, ids.slice(i, i + 500), c.ownerId ?? null);
      } else if (c.do === "share") {
        changed += await dealOut(tx, actor.organizationId, ids.slice(i, i + 500), team, i);
      } else if (c.do === "delete") {
        // Same as deleting one: a signed proposal is a record of what was agreed, so it stays.
        await tx.delete(outboundProposals).where(and(eq(outboundProposals.organizationId, actor.organizationId), inArray(outboundProposals.prospectId, ids.slice(i, i + 500)), ne(outboundProposals.status, "signed")));
        changed += (await tx.delete(P).where(where).returning({ id: P.id })).length;
      } else {
        const set = c.do === "list" ? { listId: c.listId } : { dnc: true, nextCallAt: null, waitingSince: null };
        changed += (await tx.update(P).set(set).where(where).returning({ id: P.id })).length;
      }
    }
    return { changed, matched: ids.length };
  },
});

// ---- Notes and to-dos ----

export const addNote = defineCommand({
  name: "outbound.addNote",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), body: z.string().trim().min(1, "Write a note").max(5000) }),
  run: async ({ tx, actor, emit }, v) => {
    await assertAgency(tx, actor);
    const p = await getProspect(tx, actor, v.prospectId);
    await emit({ type: "outbound.note_added", entityType: "outbound_prospect", entityId: p.id, payload: { prospectId: p.id } });
    const [n] = await tx.insert(outboundNotes).values({ organizationId: actor.organizationId, prospectId: v.prospectId, body: v.body, userId: actor.userId }).returning({ id: outboundNotes.id });
    const sees = await teamThatSees(actor.organizationId, p.id);
    return { ...n, missed: await alertMentioned(actor, v.body, { about: p.company, link: `/outbound/prospects/${p.id}`, opens: (m) => m.may("leads.view") && sees(m.userId) }) };
  },
});

export const changeNote = defineCommand({
  name: "outbound.changeNote",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), pinned: z.boolean().optional(), remove: z.boolean().optional() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const where = and(eq(outboundNotes.id, v.id), eq(outboundNotes.organizationId, actor.organizationId));
    const res = v.remove ? await tx.delete(outboundNotes).where(where).returning({ id: outboundNotes.id }) : await tx.update(outboundNotes).set({ pinned: !!v.pinned }).where(where).returning({ id: outboundNotes.id });
    if (!res.length) throw notFound("Note");
  },
});

export const addProspectTask = defineCommand({
  name: "outbound.addTask",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), title: z.string().trim().min(1, "Say what needs doing").max(200), dueAt: z.union([z.iso.datetime({ offset: true }), z.literal(""), z.null()]).optional().transform((v) => (v ? new Date(v) : null)), assigneeId: uuidOrNull, repeat: z.enum(TASK_EVERY_KEYS).nullish() }),
  run: async ({ tx, actor, emit }, v) => {
    await assertAgency(tx, actor);
    await getProspect(tx, actor, v.prospectId);
    await assertMember(tx, actor, v.assigneeId);
    const [t] = await tx.insert(tasks).values({ organizationId: actor.organizationId, title: v.title, dueAt: v.dueAt, repeat: repeatFrom(v.repeat, v.dueAt, actor.timezone), assigneeId: v.assigneeId ?? actor.userId, entityType: "outbound_prospect", entityId: v.prospectId, createdBy: actor.userId }).returning({ id: tasks.id });
    await emit({ type: "outbound.todo_added", entityType: "outbound_prospect", entityId: v.prospectId, payload: { prospectId: v.prospectId, taskId: t.id } });
    return t;
  },
});

export const finishProspectTask = defineCommand({
  name: "outbound.finishTask",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), done: z.boolean() }),
  run: async ({ tx, actor, emit }, v) => {
    await assertAgency(tx, actor);
    await assertProspectTask(tx, actor, v.id);
    if (!(await markTask({ tx, actor, emit }, v.id, v.done))) throw notFound("To-do");
  },
});

export const stopProspectTask = defineCommand({
  name: "outbound.stopTaskRepeating",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await assertProspectTask(tx, actor, id);
    await stopTask(tx, actor, id);
  },
});

/** A to-do for a prospect they can see. */
async function assertProspectTask(tx: Tx, actor: Actor, id: string) {
  const [t] = await tx.select({ id: tasks.id }).from(tasks).innerJoin(outboundProspects, and(eq(outboundProspects.id, tasks.entityId), eq(outboundProspects.organizationId, tasks.organizationId))).where(and(eq(tasks.id, id), eq(tasks.organizationId, actor.organizationId), eq(tasks.entityType, "outbound_prospect"), isNull(tasks.deletedAt)));
  if (!t) throw notFound("To-do");
}

export const prospectTasks = (tx: Tx, organizationId: string, prospectId: string) =>
  tx.select({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, repeat: tasks.repeat, who: user.name }).from(tasks).leftJoin(user, eq(user.id, tasks.assigneeId)).where(and(eq(tasks.organizationId, organizationId), eq(tasks.entityType, "outbound_prospect"), eq(tasks.entityId, prospectId), isNull(tasks.completedAt), isNull(tasks.deletedAt))).orderBy(sql`${tasks.dueAt} asc nulls last`).limit(50);

// ---- Timeline ----

export type TimelineItem = { id: string; type: "call" | "note" | "activity"; kind: string; title: string; body: string | null; who: string | null; at: Date; pinned?: boolean; callbackAt?: Date | null; /** Written in this conversation, not on their page. */ conversationId?: string };

/** Everything that happened, newest first: calls, notes and what the system recorded. */
export async function timeline(tx: Tx, organizationId: string, prospectId: string, limit = 200): Promise<TimelineItem[]> {
  const calls = await tx.select({ c: outboundCalls, who: user.name }).from(outboundCalls).leftJoin(user, eq(user.id, outboundCalls.userId)).where(and(eq(outboundCalls.organizationId, organizationId), eq(outboundCalls.prospectId, prospectId))).orderBy(desc(outboundCalls.createdAt)).limit(limit);
  const notes = await tx.select({ n: outboundNotes, who: user.name }).from(outboundNotes).leftJoin(user, eq(user.id, outboundNotes.userId)).where(and(eq(outboundNotes.organizationId, organizationId), eq(outboundNotes.prospectId, prospectId))).orderBy(desc(outboundNotes.createdAt)).limit(limit);
  // Notes written in the inbox belong to the same story. They're changed where they were written.
  const said = await tx.select({ n: conversationNotes, who: user.name }).from(conversationNotes).innerJoin(conversations, eq(conversations.id, conversationNotes.conversationId)).leftJoin(user, eq(user.id, conversationNotes.userId)).where(and(eq(conversationNotes.organizationId, organizationId), eq(conversations.prospectId, prospectId))).orderBy(desc(conversationNotes.createdAt)).limit(limit);
  const acts = await tx.select({ a: outboundActivity, who: user.name }).from(outboundActivity).leftJoin(user, eq(user.id, outboundActivity.userId)).where(and(eq(outboundActivity.organizationId, organizationId), eq(outboundActivity.prospectId, prospectId))).orderBy(desc(outboundActivity.createdAt)).limit(limit);
  const items: TimelineItem[] = [
    ...calls.map(({ c, who }) => ({ id: c.id, type: "call" as const, kind: c.outcome, title: c.outcome, body: c.note, who, at: c.createdAt, callbackAt: c.callbackAt })),
    ...notes.map(({ n, who }) => ({ id: n.id, type: "note" as const, kind: "note", title: "Note", body: n.body, who, at: n.createdAt, pinned: n.pinned })),
    ...said.map(({ n, who }) => ({ id: n.id, type: "note" as const, kind: "note", title: "Note in the inbox", body: n.body, who, at: n.createdAt, conversationId: n.conversationId })),
    ...acts.map(({ a, who }) => ({ id: a.id, type: "activity" as const, kind: a.kind, title: a.title, body: a.detail, who, at: a.createdAt })),
  ];
  return items.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at.getTime() - a.at.getTime()).slice(0, limit);
}

// ---- Duplicates ----

/** Prospects that look like the same business: same email, same phone, same website, or same name in the same city. */
export const findDuplicates = (actor: Actor) =>
  agencyQuery(actor, "leads.edit", async (tx) => {
    const rows = await tx.execute<{ why: string; ids: string[] }>(sql`
      with p as (select id, created_at, nullif(lower(trim(email)), '') as email, phone,
          nullif(regexp_replace(lower(trim(website)), '^(https?://)?(www\\.)?|/.*$', '', 'g'), '') as site,
          nullif(regexp_replace(lower(company), '[^a-z0-9]', '', 'g'), '') as name, lower(coalesce(city, '')) as city
        from outbound_prospects where organization_id = ${actor.organizationId})
      select * from (
        select 'Same email' as why, array_agg(id order by created_at) as ids from p where email is not null group by email having count(*) > 1
        union all select 'Same phone', array_agg(id order by created_at) from p where phone is not null group by phone having count(*) > 1
        union all select 'Same website', array_agg(id order by created_at) from p where site is not null group by site having count(*) between 2 and 20
        union all select 'Same name and city', array_agg(id order by created_at) from p where name is not null group by name, city having count(*) between 2 and 20
      ) g limit 100`);
    const seen = new Set<string>();
    const groups = rows.filter((g) => {
      const k = [...g.ids].sort().join();
      return seen.has(k) ? false : (seen.add(k), true);
    });
    const ids = [...new Set(groups.flatMap((g) => g.ids))];
    if (!ids.length) return [];
    const ps = await tx.select({ id: P.id, company: P.company, contactName: P.contactName, phone: P.phone, email: P.email, city: P.city, attempts: P.attempts, stage: P.stage }).from(P).where(and(eq(P.organizationId, actor.organizationId), inArray(P.id, ids)));
    const by = new Map(ps.map((p) => [p.id, p]));
    return groups.map((g) => ({ why: g.why, prospects: g.ids.slice(0, 20).flatMap((id) => by.get(id) ?? []) }));
  });

/** Tables whose rows follow the prospect when two are merged. */
export const PROSPECT_TABLES = ["outbound_calls", "outbound_notes", "outbound_activity", "outbound_deals", "outbound_messages", "outbound_replies", "outbound_bookings", "outbound_workflow_runs", "outbound_submissions", "outbound_proposals", "client_accounts", "conversations", "affiliate_referrals", "course_members", "outbound_site_checks", "outbound_orders", "outbound_subscriptions", "outbound_pay_requests", "outbound_people", "outbound_file_requests", "outbound_ad_clicks", "outbound_ad_results", "outbound_waitlist"] as const;

/** Folds one prospect into another. The kept one wins where both have a value; every "do not contact" survives. */
export const mergeProspects = defineCommand({
  name: "outbound.merge",
  permission: "leads.edit",
  input: z.object({ keepId: z.uuid(), dropId: z.uuid() }).refine((v) => v.keepId !== v.dropId, "Pick two different prospects"),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const locked = await tx.select().from(P).where(and(eq(P.organizationId, org), inArray(P.id, [v.keepId, v.dropId]))).orderBy(asc(P.id)).for("update");
    const keep = locked.find((p) => p.id === v.keepId);
    const drop = locked.find((p) => p.id === v.dropId);
    if (!keep || !drop) throw notFound("Prospect");
    // Nobody goes through the same workflow twice at once: where both are in it, the kept one carries on.
    await tx.execute(sql`update outbound_workflow_runs r set status = 'stopped', detail = 'Merged with another record', ended_at = now() where r.organization_id = ${org} and r.prospect_id = ${drop.id} and r.status = 'active' and exists (select 1 from outbound_workflow_runs k where k.workflow_id = r.workflow_id and k.prospect_id = ${keep.id} and k.status = 'active')`);
    const contact = await mergeContacts(tx, keep, drop);
    for (const t of PROSPECT_TABLES) await tx.execute(sql`update ${sql.identifier(t)} set prospect_id = ${keep.id} where prospect_id = ${drop.id} and organization_id = ${org}`);
    await tx.update(tasks).set({ entityId: keep.id }).where(and(eq(tasks.organizationId, org), eq(tasks.entityType, "outbound_prospect"), eq(tasks.entityId, drop.id)));
    await moveFiles(tx, org, drop.id, keep.id);
    const fill = <K extends keyof Prospect>(k: K) => ({ [k]: keep[k] ?? drop[k] });
    const rank = (s: string) => ({ new: 0, contacted: 1, lost: 2, meeting: 3, proposal: 4, won: 5 })[s] ?? 0;
    const later = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : a ?? b);
    const earlier = (a: Date | null, b: Date | null) => (a && b ? (a < b ? a : b) : a ?? b);
    const lastFrom = (keep.lastCalledAt?.getTime() ?? 0) >= (drop.lastCalledAt?.getTime() ?? 0) ? keep : drop;
    const stage = rank(drop.stage) > rank(keep.stage) ? drop.stage : keep.stage;
    const dnc = keep.dnc || drop.dnc;
    // What a visitor typed and nobody looked at yet stays marked, whichever record it comes from.
    const unchecked = (["email", "phone"] as const).filter((k) => {
      const has = k in contact ? contact[k as keyof typeof contact] : keep[k];
      return [keep, drop].some((p) => p.unchecked.includes(k) && p[k] !== null && p[k] === has);
    });
    await tx.delete(P).where(eq(P.id, drop.id));
    await tx
      .update(P)
      .set({
        // Turned off on either one was on purpose, and their things are together now.
        portalOff: keep.portalOff || drop.portalOff,
        ...contact, unchecked, ...fill("website"), ...fill("city"), ...fill("region"), ...fill("timezone"), ...fill("niche"), ...fill("source"), ...fill("listId"), ...fill("ownerId"),
        notes: [keep.notes, drop.notes].filter(Boolean).join("\n\n").slice(0, 8000) || null,
        tags: [...new Set([...keep.tags, ...drop.tags])].slice(0, 50),
        custom: { ...drop.custom, ...keep.custom },
        score: keep.score + drop.score,
        attempts: keep.attempts + drop.attempts,
        lastCalledAt: later(keep.lastCalledAt, drop.lastCalledAt),
        lastOutcome: lastFrom.lastOutcome,
        waitingSince: earlier(keep.waitingSince, drop.waitingSince),
        nextCallAt: dnc || ["meeting", "proposal", "won", "lost"].includes(stage) ? null : lastFrom.nextCallAt,
        stage,
        lostReason: stage === "lost" ? keep.lostReason ?? drop.lostReason : null,
        dnc,
      })
      .where(eq(P.id, keep.id));
    await recordActivity(tx, actor, keep.id, { kind: "merge", title: `Merged with ${drop.company}`, detail: [drop.contactName, drop.phone, drop.email].filter(Boolean).join(", ") || null });
    return { id: keep.id };
  },
});

// ---- Export ----

/** Everyone matching the filters as a CSV, own fields included. */
export const exportProspects = (actor: Actor, f: Audience) =>
  agencyQuery(actor, "leads.export", async (tx) => {
    const fields = await fieldsIn(tx, actor.organizationId);
    const lists = new Map((await tx.select({ id: outboundLists.id, name: outboundLists.name }).from(outboundLists).where(eq(outboundLists.organizationId, actor.organizationId))).map((l) => [l.id, l.name]));
    const rows = await tx.select().from(P).where(audienceSql(actor.organizationId, f)).orderBy(asc(P.company)).limit(50_000);
    await noteExport(actor, "outbound_prospects", rows.length, null, tx);
    const deals = new Map((await tx.select({ id: outboundDeals.prospectId, monthly: sql<number>`coalesce(sum(${outboundDeals.monthlyCents}), 0)::int`, setup: sql<number>`coalesce(sum(${outboundDeals.setupFeeCents}), 0)::int` }).from(outboundDeals).where(and(eq(outboundDeals.organizationId, actor.organizationId), inArray(outboundDeals.status, ["open", "won"]))).groupBy(outboundDeals.prospectId)).map((d) => [d.id, d]));
    const others = new Map<string, string[]>();
    for (let i = 0; i < rows.length; i += 5000)
      for (const e of await peopleOf(tx, actor.organizationId, rows.slice(i, i + 5000).map((p) => p.id))) others.set(e.prospectId, [...(others.get(e.prospectId) ?? []), [personLine(e), e.phone, e.email].filter(Boolean).join(", ")]);
    return toCsv([
      ["Company", "Contact", "Title", "Phone", "Email", "Website", "City", "State or province", "Niche", "Source", "List", "Stage", "Tags", "Score", "Tries", "Last call result", "Last called", "Do not call", "Consent", "Setup fee", "Monthly", "Notes", "Other people", "Added", ...fields.map((x) => x.label)],
      ...rows.map((p) => [p.company, p.contactName, p.title, p.phone, p.email, p.website, p.city, p.region, p.niche, p.source, p.listId ? lists.get(p.listId) : null, p.stage, p.tags.join("; "), p.score, p.attempts, p.lastOutcome, p.lastCalledAt, p.dnc ? "Yes" : "No", p.consentBasis ? CONSENT_INFO[p.consentBasis as ConsentBasis]?.label : null, (deals.get(p.id)?.setup ?? 0) / 100, (deals.get(p.id)?.monthly ?? 0) / 100, p.notes, others.get(p.id)?.join("; "), p.createdAt, ...fields.map((x) => p.custom[x.key] as string)]),
    ]);
  });
