import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { files, organizations, outboundLinks, outboundMessages } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { sniffType, storage } from "@/server/integrations/storage";
import { readSignedId, signId } from "@/server/security/signed";
import { appUrl } from "@/lib/app-url";
import { SEND_LIMIT } from "@/lib/file-requests";
import { LINK_TYPES, MAX_ATTACHED, MAX_ATTACHED_BYTES, TOO_BIG } from "@/lib/shared-files";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { agencyQuery, assertAgency, getProspect, isLiveAgency } from "./gate";

/**
 * Two kinds of files. One belongs to a prospect: only the team sees it, unless somebody puts it on their client page
 * (portal.ts), and it can go along with an email to that prospect and nobody else. The other sits behind a trigger link: whoever has the link can open it, for as long as the
 * link exists.
 */
export const PROSPECT_FILE = "prospect";
export const LINK_FILE = "outbound_link";
/** `files.kind` of what a client sent from their page (portal.ts). Nobody on the team can upload one as that. */
export const FROM_CLIENT = "from_client";
/** The same for what came in with a form (form-files.ts). Anybody can type a client's email there, so it never shows as theirs. */
export const FROM_FORM = "from_form";
const PER_PROSPECT = 100;
const LINK_CAP = 200;

export type FileRef = { id: string; name: string };

const mine = (organizationId: string, type: string) => and(eq(files.organizationId, organizationId), eq(files.entityType, type), isNull(files.deletedAt));

/** Takes away what nothing points to any more: files of deleted prospects, and ones whose link is gone or was never saved. */
export async function clearLooseFiles(organizationId: string) {
  const gone = await systemDb().execute<{ storage_key: string }>(sql`
    delete from files f where f.organization_id = ${organizationId} and (
      (f.entity_type = ${PROSPECT_FILE} and not exists (select 1 from outbound_prospects p where p.id = f.entity_id and p.organization_id = f.organization_id))
      or (f.entity_type = ${LINK_FILE} and f.created_at < now() - interval '1 day' and not exists (select 1 from outbound_links l where l.file_id = f.id)))
    returning f.storage_key`);
  await Promise.all(gone.map((g) => storage().remove(g.storage_key).catch((e) => console.error("file", e))));
}

/** What a file from outside the business really is, once it's one we take. */
export function takeable(bytes: Uint8Array): string {
  if (!bytes.byteLength) throw invalid("That file is empty.");
  if (bytes.byteLength > SEND_LIMIT) throw invalid("That file is over 4 MB.");
  const type = sniffType(bytes);
  if (!type) throw invalid("Send a PDF or a picture (JPG, PNG, WebP or HEIC).");
  return type;
}

/** Called before a new one is stored. */
export async function roomForFile(actor: Actor, kind: typeof PROSPECT_FILE | typeof LINK_FILE, prospectId: string | null, type: string) {
  await agencyQuery(actor, "leads.edit", async (tx) => {
    if (kind === PROSPECT_FILE) await getProspect(tx, actor, z.uuid().parse(prospectId));
    else if (!LINK_TYPES.split(",").includes(type)) throw invalid("Choose a PDF, or a JPG, PNG or WebP picture. Not every phone can open the others.");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(files).where(and(mine(actor.organizationId, kind), kind === PROSPECT_FILE ? and(eq(files.entityId, prospectId!), notInArray(files.kind, [FROM_CLIENT, FROM_FORM])) : undefined));
    if (n >= (kind === PROSPECT_FILE ? PER_PROSPECT : LINK_CAP)) throw precondition(kind === PROSPECT_FILE ? `A prospect can have ${PER_PROSPECT} files. Delete some first.` : `Your links can have ${LINK_CAP} files. Delete some links first.`);
  });
  await clearLooseFiles(actor.organizationId);
}

export const prospectFiles = (tx: Tx, organizationId: string, prospectId: string) =>
  tx.select({ id: files.id, name: files.filename, type: files.contentType, bytes: files.sizeBytes, at: files.createdAt, sharedAt: files.sharedAt, kind: files.kind, caption: files.caption }).from(files).where(and(mine(organizationId, PROSPECT_FILE), eq(files.entityId, prospectId))).orderBy(desc(files.createdAt));

/** The files somebody picked for an email, checked. Only this prospect's own can go. */
export async function attachable(tx: Tx, organizationId: string, prospectId: string, ids: string[]): Promise<FileRef[]> {
  const want = [...new Set(ids)];
  if (!want.length) return [];
  if (want.length > MAX_ATTACHED) throw invalid(`An email can carry ${MAX_ATTACHED} files.`);
  const rows = (await prospectFiles(tx, organizationId, prospectId)).filter((f) => want.includes(f.id));
  if (rows.length !== want.length) throw invalid("One of the files isn't there any more. Pick them again.");
  if (rows.reduce((n, f) => n + f.bytes, 0) > MAX_ATTACHED_BYTES) throw invalid(TOO_BIG);
  return rows.map((f) => ({ id: f.id, name: f.name }));
}

/** What goes out with an email, read at the moment it leaves. Null when one is missing, so nothing goes out without it. */
export async function readAttached(organizationId: string, prospectId: string, refs: FileRef[]) {
  if (!refs.length) return [];
  const rows = await systemDb().select().from(files).where(and(mine(organizationId, PROSPECT_FILE), eq(files.entityId, prospectId), inArray(files.id, refs.map((r) => r.id))));
  const out: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const r of refs) {
    const f = rows.find((x) => x.id === r.id);
    const body = f ? await storage().get(f.storageKey) : null;
    if (!f || !body) return null;
    out.push({ filename: f.filename, content: Buffer.from(body), contentType: f.contentType });
  }
  return out;
}

const removeFile = defineCommand({
  name: "outbound.deleteFile",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const [f] = await tx.select({ id: files.id, prospectId: files.entityId, key: files.storageKey }).from(files).where(and(mine(actor.organizationId, PROSPECT_FILE), eq(files.id, id))).for("update");
    if (!f) throw notFound("File");
    const [waiting] = await tx.select({ id: outboundMessages.id }).from(outboundMessages).where(and(eq(outboundMessages.organizationId, actor.organizationId), inArray(outboundMessages.status, ["scheduled", "sending"]), sql`${outboundMessages.files} @> ${JSON.stringify([{ id }])}::jsonb`)).limit(1);
    if (waiting) throw precondition("An email that's waiting to go out has this file on it. Cancel that email first.");
    await tx.delete(files).where(eq(files.id, f.id));
    return { key: f.key };
  },
});
export async function deleteProspectFile(actor: Actor, id: string) {
  const { key } = await removeFile.orThrow(actor, { id });
  await storage().remove(key).catch((e) => console.error("file", e));
}

// ---- Behind a trigger link ----

const PURPOSE = "shared-file";
export const sharedFileUrl = (id: string) => `${appUrl()}/file/${signId(PURPOSE, id)}`;

export async function assertLinkFile(tx: Tx, organizationId: string, id: string) {
  const [f] = await tx.select({ id: files.id }).from(files).where(and(mine(organizationId, LINK_FILE), eq(files.id, id)));
  if (!f) throw invalid("That file isn't there any more. Choose it again.");
}

/** A file somebody shared with a link. Gone as soon as the link is. */
export async function readSharedFile(token: string) {
  const id = readSignedId(PURPOSE, token);
  if (!id) return null;
  const [r] = await systemDb().select({ f: files, org: organizations }).from(files).innerJoin(outboundLinks, and(eq(outboundLinks.fileId, files.id), eq(outboundLinks.organizationId, files.organizationId))).innerJoin(organizations, eq(organizations.id, files.organizationId)).where(and(eq(files.id, id), eq(files.entityType, LINK_FILE), isNull(files.deletedAt))).limit(1);
  if (!r || !isLiveAgency(r.org)) return null;
  const body = await storage().get(r.f.storageKey);
  return body ? { body, name: r.f.filename, type: r.f.contentType } : null;
}

/** Files move with the record when two prospects become one. */
export const moveFiles = (tx: Tx, organizationId: string, from: string, to: string) => tx.update(files).set({ entityId: to }).where(and(eq(files.organizationId, organizationId), eq(files.entityType, PROSPECT_FILE), eq(files.entityId, from)));
