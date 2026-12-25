import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { outboundMessages, outboundPeople, outboundProspects } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { normalizePhone } from "@/lib/phone";
import { defineCommand } from "../_core/command";
import { invalid, notFound, precondition } from "../_core/errors";
import { optText } from "../_core/schemas";
import { assertAgency, recordActivity, type Prospect } from "./gate";

/**
 * Other people at a prospect. The prospect itself carries the main contact: calls, emails and texts go to them. What
 * somebody agreed to, or asked to stop, belongs to that person and moves with them when the main contact changes.
 */
const E = outboundPeople;
const P = outboundProspects;
export type Person = typeof E.$inferSelect;
const MOST = 50;

export const peopleOf = (tx: Tx, organizationId: string, prospectIds: string[]) =>
  prospectIds.length ? tx.select().from(E).where(and(eq(E.organizationId, organizationId), inArray(E.prospectId, prospectIds))).orderBy(asc(E.createdAt)) : Promise.resolve([] as Person[]);

/** "Moe Haddad, office manager" */
export const personLine = (p: Pick<Person, "name" | "title">) => [p.name, p.title].filter(Boolean).join(", ");

/** One address at one business, as an id. Matches the md5 indexes on both tables. */
export const mailKey = (organizationId: string, email: string) => createHash("md5").update(`${organizationId}:${email.toLowerCase()}`).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");

/** Whether somebody with this address said stop, on any record: a new record, or an edited one, doesn't undo it. */
export async function mailStopped(tx: Tx, organizationId: string, email: string): Promise<boolean> {
  const key = mailKey(organizationId, email).replaceAll("-", "");
  const [r] = await tx.execute<{ yes: boolean }>(sql`select
    exists (select 1 from outbound_prospects where md5(organization_id::text || ':' || lower(email)) = ${key} and dnd_email)
    or exists (select 1 from outbound_people where md5(organization_id::text || ':' || lower(email)) = ${key} and dnd_email) as yes`);
  return r.yes;
}

/** The stops that already hold for this number or address. */
async function saidStop(tx: Tx, organizationId: string, phone: string | null, email: string | null) {
  const [r] = await tx.execute<{ yes: boolean }>(sql`select
    exists (select 1 from outbound_prospects where organization_id = ${organizationId} and phone = ${phone} and dnd_sms)
    or exists (select 1 from outbound_people where organization_id = ${organizationId} and phone = ${phone} and dnd_sms) as yes`);
  return { ...(r.yes ? { dndSms: true } : {}), ...(email && (await mailStopped(tx, organizationId, email)) ? { dndEmail: true } : {}) };
}

/** The prospect, locked: two people changing who's who at once would lose somebody. */
async function lockProspect(tx: Tx, organizationId: string, id: string): Promise<Prospect> {
  const [p] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Prospect");
  return p;
}

export const savePerson = defineCommand({
  name: "outbound.savePerson",
  permission: "leads.edit",
  input: z.object({
    id: z.uuid().optional(),
    prospectId: z.uuid(),
    name: z.string().trim().min(1, "Enter their name").max(120),
    title: optText(120),
    phone: z.string().trim().max(40).default(""),
    email: z.union([z.email("Enter a valid email"), z.literal("")]).default("").transform((v) => v.toLowerCase() || null),
    dnc: z.boolean().default(false),
  }),
  run: async ({ tx, actor }, { id, prospectId, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    await lockProspect(tx, org, prospectId);
    const phone = normalizePhone(v.phone);
    if (v.phone && !phone) throw invalid("Enter a 10-digit phone number", { phone: ["Enter a 10-digit phone number"] });
    const values = { ...v, phone, ...(await saidStop(tx, org, phone, v.email)) };
    if (id) {
      const [r] = await tx.update(E).set(values).where(and(eq(E.id, id), eq(E.prospectId, prospectId), eq(E.organizationId, org))).returning({ id: E.id });
      if (!r) throw notFound("Person");
      return r;
    }
    if ((await peopleOf(tx, org, [prospectId])).length >= MOST) throw precondition(`A prospect can have ${MOST} people. Delete some first.`);
    const [r] = await tx.insert(E).values({ organizationId: org, prospectId, ...values }).returning({ id: E.id });
    return r;
  },
});

export const deletePerson = defineCommand({
  name: "outbound.deletePerson",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const [r] = await tx.delete(E).where(and(eq(E.id, id), eq(E.organizationId, actor.organizationId))).returning({ id: E.id });
    if (!r) throw notFound("Person");
  },
});

const contactOf = (p: Prospect) => ({ title: p.title, phone: p.phone, email: p.email, dndEmail: p.dndEmail, dndSms: p.dndSms, consentBasis: p.consentBasis, consentNote: p.consentNote, consentAt: p.consentAt });

/** Puts somebody else in front. The one who was there takes their place in the list. */
export const makeMain = defineCommand({
  name: "outbound.makeMain",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const [at] = await tx.select({ prospectId: E.prospectId }).from(E).where(and(eq(E.id, id), eq(E.organizationId, org)));
    if (!at) throw notFound("Person");
    const p = await lockProspect(tx, org, at.prospectId);
    const [who] = await tx.select().from(E).where(and(eq(E.id, id), eq(E.prospectId, p.id))).for("update");
    if (!who) throw notFound("Person");
    // Those were written to the person who's there now, and would reach the new one.
    const [waiting] = await tx.select({ id: outboundMessages.id }).from(outboundMessages).where(and(eq(outboundMessages.organizationId, org), eq(outboundMessages.prospectId, p.id), inArray(outboundMessages.status, ["scheduled", "sending"]))).limit(1);
    if (waiting) throw precondition(`A message to ${p.contactName ?? "the main contact"} is still waiting to go out. Cancel it under Messages first, or switch after it's sent.`);
    await tx.delete(E).where(eq(E.id, who.id));
    if (p.contactName || p.phone || p.email) await tx.insert(E).values({ organizationId: org, prospectId: p.id, name: p.contactName ?? "No name", dnc: p.dnc, ...contactOf(p) });
    await tx
      .update(P)
      .set({ contactName: who.name, title: who.title, phone: who.phone, email: who.email, dndEmail: who.dndEmail, dndSms: who.dndSms, consentBasis: who.consentBasis, consentNote: who.consentNote, consentAt: who.consentAt, dnc: p.dnc || who.dnc })
      .where(eq(P.id, p.id));
    await recordActivity(tx, actor, p.id, { kind: "person", title: `${who.name} is the main contact now`, detail: p.contactName ? `It was ${p.contactName}` : null });
    return { prospectId: p.id };
  },
});

const differs = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() !== b.trim().toLowerCase();

/**
 * Who's the main contact once two prospects are one. Two names on record means two people: neither gets the other's
 * number, address, consent or stop, and whoever isn't in front stays as a person. Otherwise one record fills the other's gaps.
 */
export async function mergeContacts(tx: Tx, keep: Prospect, drop: Prospect) {
  const save = (p: Prospect) => tx.insert(E).values({ organizationId: keep.organizationId, prospectId: keep.id, name: p.contactName ?? p.company, dnc: p.dnc, ...contactOf(p) });
  if (differs(keep.contactName, drop.contactName)) {
    const front = !keep.phone && !keep.email && (drop.phone || drop.email) ? drop : keep;
    await save(front === keep ? drop : keep);
    // Written to somebody who may not be the one getting it now.
    await tx.update(outboundMessages).set({ status: "canceled", error: "Canceled when two prospects were merged" }).where(and(eq(outboundMessages.organizationId, keep.organizationId), eq(outboundMessages.prospectId, front === keep ? drop.id : keep.id), eq(outboundMessages.status, "scheduled")));
    return { contactName: front.contactName, ...contactOf(front) };
  }
  if (differs(keep.phone, drop.phone) || differs(keep.email, drop.email)) await save(drop);
  const agreed = keep.consentBasis ? keep : drop;
  return {
    contactName: keep.contactName ?? drop.contactName,
    title: keep.title ?? drop.title,
    phone: keep.phone ?? drop.phone,
    email: keep.email ?? drop.email,
    consentBasis: agreed.consentBasis,
    consentNote: agreed.consentNote,
    consentAt: agreed.consentAt,
    dndEmail: keep.dndEmail || drop.dndEmail,
    dndSms: keep.dndSms || drop.dndSms,
  };
}

// ---- Texts from one of them ----

export const personByPhone = async (tx: Tx, organizationId: string, digits: string) =>
  (await tx.select({ id: P.id, company: P.company, contactName: E.name, dndSms: E.dndSms }).from(E).innerJoin(P, eq(P.id, E.prospectId)).where(and(eq(E.organizationId, organizationId), eq(E.phone, digits))).orderBy(sql`${E.dndSms} desc`, asc(E.createdAt)).limit(1))[0] ?? null;

/** Marks what they said on everybody with that number. Returns the prospects they belong to. */
export async function peopleTexted(tx: Tx, organizationId: string, digits: string, word: "stop" | "start" | null) {
  const all = await tx.select().from(E).where(and(eq(E.organizationId, organizationId), eq(E.phone, digits)));
  const out: { prospectId: string; name: string; consent: "opted_out" | "opted_in" | null }[] = [];
  for (const e of all) {
    const consent = word === "stop" ? ("opted_out" as const) : word === "start" && e.dndSms ? ("opted_in" as const) : null;
    if (consent) await tx.update(E).set({ dndSms: consent === "opted_out" }).where(eq(E.id, e.id));
    else if (!e.consentBasis) await tx.update(E).set({ consentBasis: "inquiry", consentNote: "They texted us", consentAt: new Date() }).where(eq(E.id, e.id));
    out.push({ prospectId: e.prospectId, name: e.name, consent });
  }
  return out;
}
