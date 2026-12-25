import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { outboundImages } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { sniffType } from "@/server/integrations/storage";
import type { PictureUse } from "@/lib/pictures";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { agencyQuery, assertAgency } from "./gate";

/**
 * The picture library: every picture on the agency's pages, blog, courses and shop, kept once and used anywhere.
 * A picture that's still used somewhere can't be deleted, so nothing public ever shows a hole.
 */

const I = outboundImages;
const MOST = 500;
const DAY = 86400_000;

const dataUrl = z.string().max(2_800_000, "That picture is too big. Try a smaller one.");
const words = (max: number) => z.string().max(4000).transform((v) => v.replace(/\s+/g, " ").trim().slice(0, max));

/** The bytes and what they really are, or null when it isn't a picture. */
function readPicture(url: string) {
  const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  const type = m ? sniffType(Buffer.from(m[1].slice(0, 64), "base64")) : null;
  return m && type && ["image/png", "image/jpeg", "image/webp"].includes(type) ? { type, data: m[1] } : null;
}

/** Keeps a picture. The browser shrinks it first; this checks that it really is one. The same picture twice is kept once. */
export const addPageImage = defineCommand({
  name: "outbound.addPageImage",
  permission: "leads.edit",
  input: z.object({ dataUrl, small: z.string().max(400_000).optional(), name: words(120).default("") }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const pic = readPicture(v.dataUrl);
    if (!pic) throw invalid("Choose a PNG, JPG or WebP picture.");
    const small = v.small ? readPicture(v.small) : null;
    if (v.small && !small) throw invalid("Choose a PNG, JPG or WebP picture.");
    const org = actor.organizationId;
    const hash = createHash("sha256").update(pic.data).digest("hex");
    const [had] = await tx.select({ id: I.id, alt: I.alt }).from(I).where(and(eq(I.organizationId, org), eq(I.hash, hash))).limit(1);
    if (had) return { ...had, had: true };
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(I).where(eq(I.organizationId, org));
    if (n >= MOST) throw precondition(`You have ${MOST} pictures, which is the most you can keep. Delete some you don't use under Pages and forms, Pictures.`);
    const [r] = await tx.insert(I).values({ organizationId: org, ...pic, small: small ? `data:${small.type};base64,${small.data}` : null, hash, name: v.name }).returning({ id: I.id, alt: I.alt });
    return { ...r, had: false };
  },
});

/** Public on purpose: these are the pictures on public pages, and an id can't be guessed. `small` is for lists. */
export async function pageImage(id: string, small = false) {
  const [i] = await systemDb().select({ type: I.type, data: small ? sql<string>`case when "small" is null then "data" else '' end` : I.data, small: small ? I.small : sql<null>`null` }).from(I).where(eq(I.id, id));
  if (!i) return null;
  const s = i.small ? readPicture(i.small) : null;
  return s ?? { type: i.type, data: i.data };
}

/**
 * Pictures must be this business's own. They're held until the save is done, so one can't be deleted in between.
 * What a picture was said to show is kept the first time, so whoever uses it next doesn't have to write it again.
 */
export async function assertPictures(tx: Tx, organizationId: string, used: { id: string | null | undefined; alt?: string | null }[]) {
  const want = [...new Set(used.flatMap((x) => (x.id ? [x.id.toLowerCase()] : [])))];
  if (!want.length) return;
  const have = await tx.select({ id: I.id, alt: I.alt }).from(I).where(and(eq(I.organizationId, organizationId), inArray(I.id, want))).orderBy(I.id).for("key share");
  if (have.length !== want.length) throw notFound("Picture");
  for (const p of have) {
    const alt = p.alt ? null : used.find((x) => x.id?.toLowerCase() === p.id && x.alt?.trim() && !x.alt.includes("{{"))?.alt;
    if (alt) await tx.update(I).set({ alt: alt.trim().slice(0, 200) }).where(and(eq(I.id, p.id), eq(I.organizationId, organizationId), eq(I.alt, "")));
  }
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Where each picture is used. Other ids in the same words are harmless: they never match a picture. */
async function uses(tx: Tx, organizationId: string): Promise<Map<string, PictureUse[]>> {
  const rows = await tx.execute<{ picture: string; kind: PictureUse["kind"]; id: string; name: string }>(sql`
    select distinct x.picture, x.kind, x.id, x.name, x.n from (
      select 1 as n, 'page' as kind, id, name, (regexp_matches(blocks::text, ${UUID}, 'gi'))[1] as picture from outbound_pages where organization_id = ${organizationId}
      union all select 2, 'post', id, title, cover_id::text from outbound_posts where organization_id = ${organizationId} and cover_id is not null
      union all select 2, 'post', id, title, (regexp_matches(body, ${`picture:(${UUID})`}, 'gi'))[1] from outbound_posts where organization_id = ${organizationId}
      union all select 3, 'course', id, title, cover_id::text from courses where organization_id = ${organizationId} and cover_id is not null
      union all select 3, 'course', id, title, (regexp_matches(sections::text, ${UUID}, 'gi'))[1] from courses where organization_id = ${organizationId}
      union all select 4, 'product', id, name, image_id::text from outbound_products where organization_id = ${organizationId} and image_id is not null
    ) x order by x.n, x.name`);
  const out = new Map<string, PictureUse[]>();
  for (const { picture, kind, id, name } of rows) {
    const key = picture.toLowerCase();
    const at = out.get(key) ?? out.set(key, []).get(key)!;
    if (!at.some((u) => u.kind === kind && u.id === id)) at.push({ kind, id, name });
  }
  return out;
}

export const listPictures = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const rows = await tx.select({ id: I.id, name: I.name, alt: I.alt, createdAt: I.createdAt }).from(I).where(eq(I.organizationId, org)).orderBy(desc(I.createdAt), I.id);
    const at = await uses(tx, org);
    // A picture from today can be on a page somebody hasn't saved yet, so clearing out leaves it alone.
    return rows.map((r) => ({ ...r, uses: at.get(r.id) ?? [], old: r.createdAt.getTime() < Date.now() - DAY }));
  });

export const savePicture = defineCommand({
  name: "outbound.savePicture",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), name: words(120), alt: words(200) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const [r] = await tx.update(I).set({ name: v.name, alt: v.alt }).where(and(eq(I.id, v.id), eq(I.organizationId, actor.organizationId))).returning({ id: I.id });
    if (!r) throw notFound("Picture");
    return r;
  },
});

/** Deletes pictures for good. One that's used says where; with several, the used ones stay. */
export const deletePictures = defineCommand({
  name: "outbound.deletePictures",
  permission: "leads.edit",
  input: z.object({ ids: z.array(z.uuid()).min(1).max(MOST) }),
  run: async ({ tx, actor }, { ids }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    const rows = await tx.select({ id: I.id }).from(I).where(and(eq(I.organizationId, org), inArray(I.id, ids))).orderBy(I.id).for("update");
    if (!rows.length) throw notFound("Picture");
    const at = await uses(tx, org);
    const free = rows.map((r) => r.id).filter((id) => !at.has(id));
    if (!free.length) {
      const names = [...new Set(rows.flatMap((r) => at.get(r.id)!.map((u) => u.name)))];
      throw precondition(`Still used on: ${names.length > 3 ? `${names.slice(0, 3).join(", ")} and more` : names.join(", ")}. Take it off there first.`);
    }
    await tx.delete(I).where(and(eq(I.organizationId, org), inArray(I.id, free)));
    return { deleted: free.length };
  },
});
