import "server-only";
import { auditLogs } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import type { ExportKey } from "@/lib/change-history";
import { query } from "../_core/command";
import type { Actor } from "../_core/actor";

/**
 * Writes down that somebody downloaded a list, before they get it: without the entry there's no file. `what` says which
 * part, such as a report's name and dates, never who was in it. Inside a transaction, pass it, or this waits for a
 * second connection while holding the first.
 */
export async function noteExport(actor: Actor, key: ExportKey, count: number, what: string | null = null, tx?: Tx): Promise<void> {
  if (!tx) return query(actor, null, (t) => noteExport(actor, key, count, what, t));
  await tx.insert(auditLogs).values({ organizationId: actor.organizationId, actorUserId: actor.userId, actorType: actor.type, action: "export", entityType: key, after: { count, ...(what ? { what } : {}) } });
}
