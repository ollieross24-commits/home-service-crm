import "server-only";
import { z } from "zod";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { q } from "@/server/db/qualified";
import { organizations, trackingLinks } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { optText } from "../_core/schemas";
import { appUrl } from "@/lib/app-url";

export function trackingUrl(code: string) {
  return `${appUrl()}/r/${code}`;
}

/** The network a link was made for, when it's one that goes under social posts. */
export const socialOf = (target: string) => (target.startsWith("social:") ? target.slice(7) : null);

/** Short, readable, no look-alike characters, so it fits on a sign if someone types it. */
export const newCode = () =>
  generateToken(8)
    .replace(/[^a-zA-Z0-9]/g, "")
    .replace(/[0OIl1]/g, "x")
    .slice(0, 7)
    .toLowerCase();

/** Each named code with its scans, the leads it brought in, and how many of those became customers. */
export async function listTrackingLinks(actor: Actor) {
  return query(actor, ["marketing.view", "settings.view"], async (tx) => {
    const rows = await tx
      .select({
        link: trackingLinks,
        leads: sql<number>`(select count(*)::int from leads l where l.tracking_link_id = ${q(trackingLinks.id)} and l.deleted_at is null)`,
        won: sql<number>`(select count(*)::int from leads l where l.tracking_link_id = ${q(trackingLinks.id)} and l.deleted_at is null and l.customer_id is not null)`,
        revenue: sql<number>`(select coalesce(sum(j.subtotal_cents - j.discount_cents), 0)::bigint from jobs j join leads l on l.customer_id = j.customer_id
          where l.tracking_link_id = ${q(trackingLinks.id)} and l.deleted_at is null and j.status = 'completed' and j.deleted_at is null)`,
      })
      .from(trackingLinks)
      .where(and(eq(trackingLinks.organizationId, actor.organizationId), isNull(trackingLinks.archivedAt)))
      .orderBy(desc(trackingLinks.createdAt));
    return rows.map((r) => ({ ...r.link, url: trackingUrl(r.link.code), leads: Number(r.leads), won: Number(r.won), revenueCents: Number(r.revenue) }));
  });
}

export const createTrackingLink = defineCommand({
  name: "marketing.createTrackingLink",
  permission: ["marketing.manage", "settings.manage"],
  input: z.object({ name: z.string().trim().min(2, "Name it after where it goes, like \"$50 off yard sign\"").max(80), offer: optText(200) }),
  run: async ({ tx, actor }, v) => {
    const code = newCode();
    const [row] = await tx.insert(trackingLinks).values({ organizationId: actor.organizationId, name: v.name, offer: v.offer, code }).returning();
    return { ...row, url: trackingUrl(row.code) };
  },
});

export const archiveTrackingLink = defineCommand({
  name: "marketing.archiveTrackingLink",
  permission: ["marketing.manage", "settings.manage"],
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, v) => {
    await tx.update(trackingLinks).set({ archivedAt: new Date() }).where(and(eq(trackingLinks.id, v.id), eq(trackingLinks.organizationId, actor.organizationId)));
  },
});

/** Public: count a scan and say where to send the person. Archived codes still work so printed signs never break. */
export async function recordScan(code: string): Promise<string | null> {
  if (!/^[a-z0-9]{4,16}$/.test(code)) return null;
  const db = systemDb();
  const [row] = await db
    .update(trackingLinks)
    .set({ scans: sql`${trackingLinks.scans} + 1`, lastScanAt: new Date() })
    .where(eq(trackingLinks.code, code))
    .returning({ organizationId: trackingLinks.organizationId, target: trackingLinks.target });
  if (!row) return null;
  const [org] = await db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, row.organizationId));
  return org ? `/q/${org.slug}?${socialOf(row.target) ? "" : "src=qr&"}t=${code}` : null;
}

/** The link a quote request came through, if the code belongs to that business. */
export async function trackingLinkFor(organizationId: string, code: string | undefined) {
  if (!code || !/^[a-z0-9]{4,16}$/.test(code)) return null;
  const [row] = await systemDb()
    .select({ id: trackingLinks.id, name: trackingLinks.name, offer: trackingLinks.offer, target: trackingLinks.target })
    .from(trackingLinks)
    .where(and(eq(trackingLinks.organizationId, organizationId), eq(trackingLinks.code, code)));
  return row ?? null;
}
