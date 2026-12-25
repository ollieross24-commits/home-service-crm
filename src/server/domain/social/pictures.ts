import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { files } from "@/server/db/schema";
import { storage } from "@/server/integrations/storage";
import { readSignedId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { invalid, precondition } from "../_core/errors";

/**
 * Pictures on social posts. They're copies kept apart from job photos, so a post doesn't change when a job does, and
 * taking a picture off a post never touches the job it came from.
 */
export const SOCIAL = "social";
const TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PICTURE_CAP = 500;

/** Called before a new one is stored: clears out what no post uses any more, then checks there's room. */
export async function roomForPicture(organizationId: string, type: string) {
  if (!TYPES.includes(type)) throw invalid("Choose a JPG, PNG or WebP picture.");
  const db = systemDb();
  const gone = await db.execute<{ storage_key: string }>(sql`
    update files f set deleted_at = now()
    where f.organization_id = ${organizationId} and f.entity_type = ${SOCIAL} and f.deleted_at is null and f.created_at < now() - interval '1 day'
      and not exists (select 1 from social_posts p where p.organization_id = f.organization_id and p.pictures ? f.id::text)
    returning f.storage_key`);
  await Promise.all(gone.map((g) => storage().remove(g.storage_key).catch(() => {})));
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(files).where(and(eq(files.organizationId, organizationId), eq(files.entityType, SOCIAL), isNull(files.deletedAt)));
  if (n >= PICTURE_CAP) throw precondition(`Your posts hold ${PICTURE_CAP} pictures. Delete some old posts first.`);
}

const PURPOSE = "social-picture";
/** An address Make or Zapier can fetch the picture from. It can't be guessed, and it only ever opens a post's picture. */
export const pictureUrl = (id: string, type = "image/jpeg") => `${appUrl()}/api/social-picture/${signId(PURPOSE, id)}.${type.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg"}`;

export async function publicPicture(token: string) {
  const id = readSignedId(PURPOSE, token.replace(/\.(jpg|png|webp)$/, ""));
  if (!id) return null;
  const [f] = await systemDb().select({ key: files.storageKey, type: files.contentType }).from(files).where(and(eq(files.id, id), eq(files.entityType, SOCIAL), isNull(files.deletedAt)));
  const body = f ? await storage().get(f.key) : null;
  return f && body ? { body, type: f.type } : null;
}
