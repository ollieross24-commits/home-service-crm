import "server-only";
import { z } from "zod";
import { and, asc, eq, sql } from "drizzle-orm";
import { outboundProspects } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { normalizePhone } from "@/lib/phone";
import { timezoneForRegion } from "@/lib/outbound";
import { readClick, type AdClick } from "@/lib/ad-clicks";
import { validZone } from "@/lib/booking-slots";
import { publicBase } from "@/server/own-address";
import type { Actor } from "../_core/actor";
import { creditProspect } from "../affiliates/credit";
import { keepAdClick } from "./ads";
import { detailsChanged, type Emit, type Prospect } from "./gate";

/** The ad mark a visitor's browser sends along with what they typed. Anything that isn't one is dropped. */
export const adInput = z.unknown().optional().transform((v) => readClick(v));
/** Which ad they came from, and the page they were on, for `Visitor.ad`. */
export const fromAd = async (organizationId: string, click: AdClick | null, path: string, pixel = false): Promise<Visitor["ad"]> => (click ? { click, page: `${await publicBase(organizationId)}${path}`, pixel } : null);

/** People who write to us first: a booking page, a form, a landing page. */
export type Visitor = { name?: string | null; company?: string | null; email?: string | null; phone?: string | null; website?: string | null; city?: string | null; region?: string | null; timezone?: string | null; source: string; consentNote: string; /** null: they never asked to hear from us, so nothing is recorded. */ consent?: "express" | "inquiry" | null; custom?: Record<string, unknown>; /** The affiliate link they came from, if any. Only counts for somebody new. */ affiliate?: string | null; /** The ad they tapped to get here, and the page they left their details on. */ ad?: { click: AdClick; page: string; pixel?: boolean } | null };

/**
 * Plain words only. A name is later put in an email, so it can't carry an address or markup. Addresses go last: taking
 * other characters out first means none of them can hide one ("ht[tps://").
 */
export const plainName = (s: string | null | undefined, max = 80) =>
  (s ?? "")
    .replace(/\s+/g, " ")
    .replace(/[<>{}[\]\\|\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g, "")
    .replace(/(?:https?:\/\/|www\.)\S*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * Finds the prospect this visitor already is, or adds them. What a visitor types never replaces what's on record, it
 * only fills gaps: anyone can type anyone's email address.
 */
export async function intakeProspect(ctx: { tx: Tx; actor: Pick<Actor, "organizationId" | "userId">; emit: Emit }, v: Visitor, known?: Prospect | null): Promise<{ prospect: Prospect; isNew: boolean }> {
  const { tx, actor } = ctx;
  const P = outboundProspects;
  const org = actor.organizationId;
  const email = v.email?.trim().toLowerCase() || null;
  const phone = normalizePhone(v.phone);
  const name = plainName(v.name) || null;
  const company = plainName(v.company, 120) || null;
  let p = known ?? null;
  if (!p && email) [p] = await tx.select().from(P).where(and(eq(P.organizationId, org), sql`lower(${P.email}) = ${email}`)).orderBy(asc(P.createdAt)).limit(1).for("update");
  // The same phone with a different email is somebody else until a person says otherwise.
  if (!p && phone) [p] = await tx.select().from(P).where(and(eq(P.organizationId, org), eq(P.phone, phone), email ? sql`coalesce(${P.email}, '') = ''` : undefined)).orderBy(asc(P.createdAt)).limit(1).for("update");
  const consent = v.consent === undefined ? "inquiry" : v.consent;
  const agreed = consent && { consentBasis: consent, consentNote: v.consentNote.slice(0, 500), consentAt: new Date() };
  if (p) {
    const set: Partial<typeof P.$inferInsert> = {
      ...(!p.email && email ? { email } : {}),
      ...(!p.phone && phone ? { phone } : {}),
      ...(!p.contactName && name ? { contactName: name } : {}),
      ...(!p.website && v.website ? { website: v.website } : {}),
      ...(!p.city && v.city ? { city: plainName(v.city) } : {}),
      ...(!p.region && v.region ? { region: v.region } : {}),
      ...(!p.timezone && validZone(v.timezone) ? { timezone: v.timezone } : {}),
      ...(v.custom && Object.keys(v.custom).length ? { custom: { ...v.custom, ...p.custom } } : {}),
      // Asking again starts the six months over. A clear yes already on file is stronger, so it stays.
      ...(agreed && p.consentBasis !== "express" ? agreed : {}),
    };
    const [row] = Object.keys(set).length ? await tx.update(P).set(set).where(and(eq(P.id, p.id), eq(P.organizationId, org))).returning() : [p];
    await detailsChanged(ctx, p.id, p, row);
    if (v.ad) await keepAdClick(tx, row, v.ad.click, v.ad);
    return { prospect: row, isNew: false };
  }
  const [row] = await tx
    .insert(P)
    .values({ organizationId: org, company: company ?? name ?? email ?? "Unknown business", contactName: name, email, phone, website: v.website ?? null, city: plainName(v.city) || null, region: v.region ?? null, timezone: validZone(v.timezone) ? v.timezone : timezoneForRegion(v.region), source: v.source, custom: v.custom ?? {}, ...(agreed || {}) })
    .returning();
  await ctx.emit({ type: "outbound.prospect_added", entityType: "outbound_prospect", entityId: row.id, payload: { source: v.source } });
  if (v.ad) await keepAdClick(tx, row, v.ad.click, v.ad);
  if (v.affiliate) await creditProspect(tx, org, row, v.affiliate);
  return { prospect: row, isNew: true };
}
