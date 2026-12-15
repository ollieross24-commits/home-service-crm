import "server-only";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { files, invoices, jobs } from "@/server/db/schema";
import { storage } from "@/server/integrations/storage";
import { pairPhotos, type PhotoPair } from "@/lib/before-after";

/**
 * A job's before and after photos as matched pairs, for the pages a customer opens from a private link. Photos are only
 * ever reached through a link that points at the job (or its invoice), and only the ones that belong to a pair.
 */

const validToken = (t: string) => /^[A-Za-z0-9_-]{16,64}$/.test(t);

async function pairsFor(organizationId: string, jobId: string | null, invoiceId?: string): Promise<PhotoPair[]> {
  const owners = [
    ...(jobId ? [and(eq(files.entityType, "job"), eq(files.entityId, jobId))] : []),
    ...(invoiceId ? [and(eq(files.entityType, "invoice"), eq(files.entityId, invoiceId))] : []),
  ];
  if (!owners.length) return [];
  const rows = await systemDb()
    .select({ id: files.id, kind: files.kind, createdAt: files.createdAt })
    .from(files)
    .where(and(eq(files.organizationId, organizationId), or(...owners), inArray(files.kind, ["photo_before", "photo_after"]), isNull(files.deletedAt)))
    .orderBy(asc(files.createdAt));
  return pairPhotos(rows);
}

/** The pairs for a job a customer's job-page link points to. */
export async function publicJobPairs(token: string): Promise<PhotoPair[]> {
  if (!validToken(token)) return [];
  const [j] = await systemDb().select({ id: jobs.id, organizationId: jobs.organizationId }).from(jobs).where(and(eq(jobs.confirmationToken, token), isNull(jobs.deletedAt)));
  return j ? pairsFor(j.organizationId, j.id) : [];
}

/** The pairs for the job an invoice link points to. Drafts aren't visible to customers, so they have none. */
export async function publicInvoicePairs(token: string): Promise<PhotoPair[]> {
  if (!validToken(token)) return [];
  const [i] = await systemDb()
    .select({ id: invoices.id, jobId: invoices.jobId, organizationId: invoices.organizationId, status: invoices.status })
    .from(invoices)
    .where(eq(invoices.publicToken, token));
  return i && i.status !== "draft" ? pairsFor(i.organizationId, i.jobId, i.id) : [];
}

/** One photo from the pairs a link allows, or null. */
export async function publicPairPhoto(pairs: readonly PhotoPair[], id: string) {
  if (!pairs.some((p) => p.before === id || p.after === id)) return null;
  const [f] = await systemDb().select({ storageKey: files.storageKey, contentType: files.contentType }).from(files).where(and(eq(files.id, id), isNull(files.deletedAt)));
  if (!f) return null;
  const body = await storage().get(f.storageKey);
  return body ? { body, contentType: f.contentType } : null;
}
