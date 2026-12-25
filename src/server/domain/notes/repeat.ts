import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { memberships, tasks } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { nextDue, taskRepeat, type TaskEvery } from "@/lib/repeats";
import type { Actor } from "../_core/actor";
import type { CommandContext } from "../_core/command";
import { invalid } from "../_core/errors";

const nextKey = (id: string) => `repeat:${id}`;

/** What to save for a new to-do. It needs a first date to count from. */
export function repeatFrom(every: TaskEvery | null | undefined, dueAt: Date | null, tz: string) {
  if (!every) return null;
  if (!dueAt) throw invalid("Pick when it's due first, so it can come back", { dueAt: ["Pick a date"] });
  return taskRepeat(every, dueAt, tz);
}

/**
 * Checks a to-do off, or puts it back. Checking off one that repeats makes the next, once. Putting it back takes the
 * next away again, unless somebody already did that one. Callers check who may do this.
 */
export async function markTask({ tx, actor, emit }: Pick<CommandContext, "tx" | "actor" | "emit">, id: string, done: boolean, now = new Date()) {
  const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.organizationId, actor.organizationId), isNull(tasks.deletedAt))).for("update");
  if (!t) return false;
  if (!!t.completedAt === done) return true;
  await tx.update(tasks).set({ completedAt: done ? now : null, completedBy: done ? actor.userId : null }).where(eq(tasks.id, t.id));
  if (!done) {
    await tx.delete(tasks).where(and(eq(tasks.organizationId, t.organizationId), eq(tasks.sourceKey, nextKey(t.id)), isNull(tasks.completedAt), isNull(tasks.deletedAt)));
    return true;
  }
  if (t.entityType === "outbound_prospect" && t.entityId) await emit({ type: "outbound.todo_done", entityType: "outbound_prospect", entityId: t.entityId, payload: { prospectId: t.entityId, taskId: t.id } });
  if (!t.repeat || !t.dueAt) return true;
  // Somebody who left doesn't get new work. Whoever finished it does.
  const [still] = t.assigneeId ? await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, t.organizationId), eq(memberships.userId, t.assigneeId), eq(memberships.status, "active"))) : [];
  await tx
    .insert(tasks)
    .values({ organizationId: t.organizationId, title: t.title, description: t.description, entityType: t.entityType, entityId: t.entityId, createdBy: t.createdBy, assigneeId: still?.id ?? actor.userId, dueAt: nextDue(t.dueAt, t.repeat, actor.timezone, now), repeat: t.repeat, sourceKey: nextKey(t.id) })
    .onConflictDoNothing({ target: [tasks.organizationId, tasks.sourceKey] });
  return true;
}

/** This one stays, and nothing comes after it. */
export async function stopTask(tx: Tx, actor: Actor, id: string) {
  await tx.update(tasks).set({ repeat: null }).where(and(eq(tasks.id, id), eq(tasks.organizationId, actor.organizationId)));
}
