import "server-only";
import { isDeepStrictEqual } from "node:util";
import { and, eq } from "drizzle-orm";
import { domainEvents, memberships, organizations, outboundActivity, outboundLists, outboundProspects } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { assertTheirs, query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { OWN_DETAILS } from "@/lib/outbound-workflows";
import { invalid, notFound, precondition } from "../_core/errors";

/**
 * Outbound calling for an agency that sells by cold call. Two locks guard it: the business must be an outbound
 * agency, and it must be the platform owner's own (billing "exempt"). Hidden menus are not the gate: every command
 * and query checks again.
 */
export async function assertAgency(tx: Tx, actor: Pick<Actor, "organizationId">) {
  const [o] = await tx.select({ industries: organizations.industries, billingStatus: organizations.billingStatus }).from(organizations).where(eq(organizations.id, actor.organizationId));
  if (!o || !o.industries.includes("agency") || o.billingStatus !== "exempt") throw notFound("Page");
}

/** Reads inside the gate. */
export async function agencyQuery<T>(actor: Actor, perm: "leads.view" | "leads.edit" | "leads.export", fn: (tx: Tx) => Promise<T>) {
  return query(actor, perm, async (tx) => {
    await assertAgency(tx, actor);
    return fn(tx);
  });
}

/** Whether this business may use outbound at all (for pages: notFound() when false). */
export async function agencyEnabled(actor: Actor): Promise<boolean> {
  return query(actor, null, async (tx) => {
    try {
      await assertAgency(tx, actor);
      return true;
    } catch {
      return false;
    }
  });
}

/** For settings that hand out or change something for everybody's prospects. Somebody who works with their own only can't. */
export function assertSeesAll(actor: Pick<Actor, "ownProspectsOnly">) {
  if (actor.ownProspectsOnly) throw precondition("This covers everybody's prospects. Ask somebody who sees all of them to do it.");
}

export const maySetUpForAll = (actor: Actor) => can(actor, "leads.export") && !actor.ownProspectsOnly;

export type Prospect = typeof outboundProspects.$inferSelect;

export async function getProspect(tx: Tx, actor: Pick<Actor, "organizationId"> & Partial<Pick<Actor, "userId" | "ownProspectsOnly">>, id: string): Promise<Prospect> {
  const [p] = await tx.select().from(outboundProspects).where(and(eq(outboundProspects.id, id), eq(outboundProspects.organizationId, actor.organizationId)));
  if (!p) throw notFound("Prospect");
  // Also for one that was found by something typed, like an email, instead of by its id.
  if (actor.ownProspectsOnly) await assertTheirs(tx, { ownProspectsOnly: true, userId: actor.userId ?? null }, p.id);
  return p;
}

/** An owner must be someone who works here. Foreign keys alone would accept any Squall user. */
export async function assertMember(tx: Tx, actor: Pick<Actor, "organizationId">, userId: string | null | undefined) {
  if (!userId) return;
  const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, userId), eq(memberships.status, "active")));
  if (!m) throw invalid("Choose an active team member");
}

export async function assertList(tx: Tx, actor: Pick<Actor, "organizationId">, listId: string | null | undefined) {
  if (!listId) return;
  const [l] = await tx.select({ id: outboundLists.id }).from(outboundLists).where(and(eq(outboundLists.id, listId), eq(outboundLists.organizationId, actor.organizationId)));
  if (!l) throw notFound("Call list");
}

export type ActivityKind = "stage" | "deal" | "tag" | "consent" | "email" | "sms" | "form" | "booking" | "workflow" | "proposal" | "click" | "merge" | "client" | "referral" | "course" | "report" | "order" | "person" | "portal";

/** Adds a line to a prospect's timeline. */
export async function recordActivity(tx: Tx, actor: Pick<Actor, "organizationId" | "userId">, prospectId: string, a: { kind: ActivityKind; title: string; detail?: string | null; link?: string | null }) {
  await tx.insert(outboundActivity).values({ organizationId: actor.organizationId, prospectId, kind: a.kind, title: a.title.slice(0, 200), detail: a.detail?.slice(0, 2000) ?? null, link: a.link ?? null, userId: actor.userId });
}

export type Emit = (e: { type: string; entityType?: string; entityId?: string; payload?: Record<string, unknown> }) => Promise<void>;

/** What a command's `run` gets, for work nobody signed in started (a visitor booked, a link was tapped). */
export function visitorCtx(tx: Tx, organizationId: string, userId: string | null = null): { tx: Tx; actor: { organizationId: string; userId: string | null }; emit: Emit } {
  return { tx, actor: { organizationId, userId }, emit: async (e) => void (await tx.insert(domainEvents).values({ organizationId, type: e.type, entityType: e.entityType, entityId: e.entityId, payload: e.payload ?? {}, actorUserId: userId })) };
}

type Details = Partial<Pick<Prospect, "city" | "niche" | "custom">>;
/** Tells workflows which of somebody's details are different now. Says nothing when a save changed nothing. */
export async function detailsChanged({ emit }: { emit: Emit }, prospectId: string, was: Details, now: Details) {
  const own = OWN_DETAILS.filter((d) => d.column in now && (was[d.column] || null) !== (now[d.column] || null)).map((d) => d.key as string);
  const mine = now.custom ? [...new Set([...Object.keys(was.custom ?? {}), ...Object.keys(now.custom)])].filter((k) => !isDeepStrictEqual(was.custom?.[k], now.custom![k])) : [];
  const keys = [...own, ...mine];
  if (keys.length) await emit({ type: "outbound.detail_changed", entityType: "outbound_prospect", entityId: prospectId, payload: { prospectId, keys } });
}

export const isLiveAgency = (o: typeof organizations.$inferSelect) => !o.deletedAt && !o.suspendedAt && o.industries.includes("agency") && o.billingStatus === "exempt";

/** The live agency behind a public page, or null when it's closed, suspended or not an agency. */
export async function liveAgency(tx: Tx, organizationId: string) {
  const [o] = await tx.select().from(organizations).where(eq(organizations.id, organizationId));
  return o && isLiveAgency(o) ? o : null;
}
