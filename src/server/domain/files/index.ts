import "server-only";
import { z } from "zod";
import { and, desc, eq, isNull } from "drizzle-orm";
import { files, invoices, jobAssignments, jobs } from "@/server/db/schema";
import { storage, sniffType } from "@/server/integrations/storage";
import { defineCommand, query } from "../_core/command";
import { can, assertCan, type Actor } from "../_core/actor";
import { forbidden, invalid, notFound } from "../_core/errors";
import { visibilityFilter } from "../jobs";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** Files of the outbound side have their own rules, in outbound/files.ts. */
const isOutbound = (t: string | null): t is "prospect" | "outbound_link" => t === "prospect" || t === "outbound_link";

export type UploadKind = "photo_before" | "photo_after" | "photo" | "receipt" | "document";

/** Who may attach files to what. */
async function assertCanAttach(actor: Actor, entityType: string | null, entityId: string | null) {
  if (entityType === "job" && entityId) {
    if (can(actor, "jobs.edit")) return;
    assertCan(actor, "jobs.update_status");
    const mine = await query(actor, null, (tx) =>
      tx.select({ id: jobAssignments.id }).from(jobAssignments).where(and(eq(jobAssignments.jobId, entityId), eq(jobAssignments.userId, actor.userId!))),
    );
    if (!mine.length) throw forbidden("You're not assigned to this job.");
    return;
  }
  if (entityType === "invoice" && entityId) return assertCan(actor, "invoices.edit");
  if (entityType === "expense" || entityType === null) return assertCan(actor, ["expenses.create", "jobs.edit", "customers.edit"]);
  if (entityType === "social") return assertCan(actor, "marketing.manage");
  if (isOutbound(entityType)) return assertCan(actor, "leads.edit");
  // Only the public form puts these in (outbound/form-files.ts).
  if (entityType === "outbound_form") throw forbidden("That can't be added here.");
  assertCan(actor, ["customers.edit", "jobs.edit"]);
}

/** Validates (size + real file type), stores privately, and records metadata. */
export async function uploadFile(actor: Actor, f: { name: string; bytes: Uint8Array; kind: UploadKind; entityType: string | null; entityId: string | null; caption?: string | null }) {
  if (f.bytes.byteLength === 0) throw invalid("The file is empty.");
  if (f.bytes.byteLength > MAX_UPLOAD_BYTES) throw invalid("Files can be up to 10 MB.");
  const type = sniffType(f.bytes);
  if (!type) throw invalid("Only photos (JPG, PNG, WebP, HEIC) and PDFs can be uploaded.");
  if (f.kind.startsWith("photo") && type === "application/pdf") throw invalid("Choose a photo.");
  await assertCanAttach(actor, f.entityType, f.entityId);
  if (f.entityType === "job" && f.entityId) {
    const [j] = await query(actor, null, (tx) => tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, f.entityId!), eq(jobs.organizationId, actor.organizationId))));
    if (!j) throw notFound("Job");
  }
  if (f.entityType === "invoice" && f.entityId) {
    const [inv] = await query(actor, null, (tx) => tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.id, f.entityId!), eq(invoices.organizationId, actor.organizationId))));
    if (!inv) throw notFound("Invoice");
  }
  if (f.entityType === "social") await (await import("../social/pictures")).roomForPicture(actor.organizationId, type);
  if (isOutbound(f.entityType)) await (await import("../outbound/files")).roomForFile(actor, f.entityType, f.entityId, type);
  const id = crypto.randomUUID();
  const key = `${actor.organizationId}/${new Date().toISOString().slice(0, 7)}/${id}.${EXT[type]}`;
  await storage().put(key, f.bytes, type);
  const cmd = defineCommand({
    name: "files.record",
    permission: null,
    input: z.object({}),
    run: async ({ tx, emit }) => {
      await tx.insert(files).values({
        id,
        organizationId: actor.organizationId,
        storageKey: key,
        filename: f.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || `${id}.${EXT[type]}`,
        contentType: type,
        sizeBytes: f.bytes.byteLength,
        entityType: f.entityType,
        entityId: f.entityId,
        kind: f.kind,
        caption: f.caption ?? null,
        uploadedBy: actor.userId,
      });
      if (f.entityType === "job") await emit({ type: "job.photo_added", entityType: "job", entityId: f.entityId!, payload: { fileId: id, kind: f.kind } });
    },
  });
  await cmd.orThrow(actor, {});
  return { id, contentType: type };
}

/** Whether someone may open a file, going by the record it's attached to. */
async function canSeeFile(actor: Actor, f: typeof files.$inferSelect): Promise<boolean> {
  if (actor.userId && f.uploadedBy === actor.userId) return true;
  switch (f.entityType) {
    case "job": {
      // Invoices show their job's photos, so invoice people can open them as well.
      if (can(actor, "jobs.view") || can(actor, "invoices.view")) return true;
      const [j] = await query(actor, null, (tx) => tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, f.entityId!), eq(jobs.organizationId, actor.organizationId), visibilityFilter(actor))));
      return Boolean(j);
    }
    case "invoice":
      return can(actor, "invoices.view");
    case "expense":
    case null: // a receipt that isn't on an expense yet
      return can(actor, "expenses.view");
    case "lead":
    case "prospect":
    case "outbound_link":
      return can(actor, "leads.view");
    case "customer":
      return can(actor, "customers.view") || can(actor, "customers.view_assigned") || can(actor, "service_plans.view");
    // Somebody is still filling in the form it's for. It has no owner until they send it.
    case "outbound_form":
      return false;
    case "social":
      return can(actor, "marketing.view");
    case "light_mockup":
      return can(actor, "estimates.view") || can(actor, "jobs.view");
    default:
      return can(actor, "customers.view");
  }
}

/** Returns the file only if it belongs to the actor's organization (row-level security) and they can see its parent. */
export async function readFileForActor(actor: Actor, id: string) {
  const [row] = await query(actor, null, (tx) => tx.select().from(files).where(and(eq(files.id, id), eq(files.organizationId, actor.organizationId), isNull(files.deletedAt))));
  if (!row) return null;
  if (!(await canSeeFile(actor, row))) return null;
  const body = await storage().get(row.storageKey);
  return body ? { meta: row, body } : null;
}

export async function listEntityFiles(actor: Actor, entityType: string, entityId: string) {
  return query(actor, null, (tx) =>
    tx
      .select()
      .from(files)
      .where(and(eq(files.organizationId, actor.organizationId), eq(files.entityType, entityType), eq(files.entityId, entityId), isNull(files.deletedAt)))
      .orderBy(desc(files.createdAt)),
  );
}

export const deleteFile = defineCommand({
  name: "files.delete",
  permission: null,
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [row] = await tx.select().from(files).where(and(eq(files.id, input.id), eq(files.organizationId, actor.organizationId), isNull(files.deletedAt)));
    if (!row) throw notFound("File");
    // A post may be about to go out with it, so only people who look after posts can take it away.
    if (isOutbound(row.entityType) || row.entityType === "outbound_form") throw notFound("File");
    if (row.entityType === "social") assertCan(actor, "marketing.manage");
    else if (row.uploadedBy !== actor.userId) assertCan(actor, ["jobs.edit", "expenses.edit"]);
    await tx.update(files).set({ deletedAt: new Date() }).where(eq(files.id, row.id));
  },
});
