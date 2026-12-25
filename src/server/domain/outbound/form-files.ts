import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { files } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { storage } from "@/server/integrations/storage";
import { rateLimit } from "@/server/security/rate-limit";
import { readSignedId, signId } from "@/server/security/signed";
import { MOST_FILES } from "@/lib/landing-pages";
import { FILE_EXT, safeFileName } from "@/lib/shared-files";
import { invalid, precondition } from "../_core/errors";
import { FROM_FORM, PROSPECT_FILE, takeable } from "./files";

/**
 * Files somebody adds to a form. A request carries about 4 MB, so each goes ahead by itself and waits with the page.
 * The browser gets a signed name for it, and sending the form trades those names for files on the prospect. What's
 * never sent in is thrown out after a day.
 */
export const FORM_FILE = "outbound_form";
const PURPOSE = "form-file";
/** What one business takes from all its forms in a day, and what one prospect can hold from them. */
const A_DAY = 300;
const PER_PROSPECT = 200;

export async function keepFormFile(org: { id: string; name: string }, pageId: string, v: { name: string; bytes: Uint8Array }) {
  const type = takeable(v.bytes);
  if (!(await rateLimit(`form-file:org:${org.id}`, A_DAY, 86400))) throw precondition(`${org.name} can't take more files today. Leave them out, or send them another way.`);
  const id = crypto.randomUUID();
  const key = `${org.id}/${new Date().toISOString().slice(0, 7)}/${id}.${FILE_EXT[type]}`;
  await storage().put(key, v.bytes, type);
  try {
    await systemDb().insert(files).values({ id, organizationId: org.id, storageKey: key, filename: safeFileName(v.name, type), contentType: type, sizeBytes: v.bytes.byteLength, entityType: FORM_FILE, entityId: pageId, kind: FROM_FORM });
  } catch (e) {
    await storage().remove(key).catch((x) => console.error("file", x));
    throw e;
  }
  return signId(PURPOSE, id);
}

/** Moves the files of one answer to the prospect. Each works once, and only on the page it was sent to. */
export async function attachFormFiles(tx: Tx, organizationId: string, pageId: string, prospectId: string, q: { id: string; label: string }, tokens: string[]): Promise<{ id: string; name: string }[]> {
  if (!tokens.length) return [];
  const again = () => invalid("Please check the highlighted questions.", { [q.id]: ["These didn't come through. Press the button again to send them."] });
  const ids = [...new Set(tokens)].map((t) => readSignedId(PURPOSE, t));
  if (ids.length > MOST_FILES || ids.some((x) => !x)) throw again();
  const loose = and(eq(files.organizationId, organizationId), eq(files.entityType, FORM_FILE), eq(files.entityId, pageId), inArray(files.id, ids as string[]));
  const rows = await tx.update(files).set({ entityType: PROSPECT_FILE, entityId: prospectId, caption: q.label }).where(loose).returning({ id: files.id, name: files.filename });
  if (rows.length !== ids.length) throw again();
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(files).where(and(eq(files.organizationId, organizationId), eq(files.entityType, PROSPECT_FILE), eq(files.entityId, prospectId), eq(files.kind, FROM_FORM)));
  if (n > PER_PROSPECT) throw invalid("Please check the highlighted questions.", { [q.id]: ["There's no room for more files from you. Leave them out."] });
  return ids.map((id) => rows.find((r) => r.id === id)!);
}

/** Which of these the team hasn't deleted since. */
export async function stillThere(tx: Tx, organizationId: string, refs: { id: string }[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  return new Set((await tx.select({ id: files.id }).from(files).where(and(eq(files.organizationId, organizationId), eq(files.entityType, PROSPECT_FILE), isNull(files.deletedAt), inArray(files.id, refs.map((r) => r.id))))).map((r) => r.id));
}

/** Once a day, for every business. */
export async function clearFormFiles(): Promise<number> {
  const gone = await systemDb().execute<{ storage_key: string }>(sql`delete from files where entity_type = ${FORM_FILE} and created_at < now() - interval '1 day' returning storage_key`);
  await Promise.all(gone.map((g) => storage().remove(g.storage_key).catch((e) => console.error("file", e))));
  return gone.length;
}
