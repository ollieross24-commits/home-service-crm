import "server-only";
import { TASK_EVERY_KEYS } from "@/lib/repeats";
import { markTask, repeatFrom, stopTask } from "./repeat";
import { z } from "zod";
import { and, asc, desc, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { Permission } from "@/server/auth/permissions";
import type { Tx } from "@/server/db/client";
import { customers, estimates, jobAssignments, jobs, leads, notes, tasks, user } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import { assertCan, type Actor } from "../_core/actor";
import { notFound } from "../_core/errors";
import { optText, uuidOrNull } from "../_core/schemas";
import { alertMentioned } from "../notifications/mentions";

const ENTITY_EDIT: Record<string, Permission[]> = {
  customer: ["customers.edit"],
  lead: ["leads.edit"],
  job: ["jobs.edit", "jobs.update_status"],
  estimate: ["estimates.edit"],
};

const entityType = z.enum(["customer", "lead", "job", "estimate"]);
type Kind = z.output<typeof entityType>;

/** What a note is about, and who may open that page. Null when it isn't one of this business's. */
async function subject(tx: Tx, org: string, kind: Kind, id: string): Promise<{ about: string; link: string; opens: (m: { userId: string; may: (p: Permission) => boolean }) => boolean } | null> {
  if (kind === "customer") {
    const [c] = await tx.select({ name: customers.displayName }).from(customers).where(and(eq(customers.id, id), eq(customers.organizationId, org), isNull(customers.deletedAt)));
    return c ? { about: c.name, link: `/customers/${id}`, opens: (m) => m.may("customers.view") } : null;
  }
  if (kind === "lead") {
    const [l] = await tx.select({ name: leads.displayName }).from(leads).where(and(eq(leads.id, id), eq(leads.organizationId, org)));
    return l ? { about: l.name, link: `/leads/${id}`, opens: (m) => m.may("leads.view") } : null;
  }
  if (kind === "estimate") {
    const [e] = await tx.select({ number: estimates.number }).from(estimates).where(and(eq(estimates.id, id), eq(estimates.organizationId, org)));
    return e ? { about: `estimate #${e.number}`, link: `/estimates/${id}`, opens: (m) => m.may("estimates.view") } : null;
  }
  const [j] = await tx.select({ number: jobs.number, sales: jobs.salespersonId, by: jobs.createdBy }).from(jobs).where(and(eq(jobs.id, id), eq(jobs.organizationId, org)));
  if (!j) return null;
  // The same rule as visibilityFilter in jobs: everything, or only the ones that are theirs.
  const on = new Set((await tx.select({ u: jobAssignments.userId }).from(jobAssignments).where(and(eq(jobAssignments.jobId, id), eq(jobAssignments.active, true)))).map((a) => a.u));
  return { about: `job #${j.number}`, link: `/jobs/${id}`, opens: (m) => m.may("jobs.view") || (m.may("jobs.view_assigned") && (on.has(m.userId) || j.sales === m.userId || j.by === m.userId)) };
}

export const addNote = defineCommand({
  name: "notes.add",
  permission: null,
  input: z.object({ entityType, entityId: z.uuid(), body: z.string().trim().min(1, "Write something").max(5000), pinned: z.boolean().default(false) }),
  run: async ({ tx, actor, emit }, input) => {
    assertCan(actor, ENTITY_EDIT[input.entityType]);
    const s = await subject(tx, actor.organizationId, input.entityType, input.entityId);
    if (!s) throw notFound("What the note is about");
    const [row] = await tx.insert(notes).values({ organizationId: actor.organizationId, ...input, authorId: actor.userId }).returning({ id: notes.id });
    await emit({ type: "note.added", entityType: input.entityType, entityId: input.entityId, payload: { noteId: row.id } });
    return { ...row, missed: await alertMentioned(actor, input.body, s) };
  },
});

export const deleteNote = defineCommand({
  name: "notes.delete",
  permission: null,
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [n] = await tx.select().from(notes).where(and(eq(notes.id, input.id), eq(notes.organizationId, actor.organizationId), isNull(notes.deletedAt)));
    if (!n) throw notFound("Note");
    if (n.authorId !== actor.userId) assertCan(actor, ["customers.delete", "team.manage"]);
    await tx.update(notes).set({ deletedAt: new Date() }).where(eq(notes.id, n.id));
  },
});

export const toggleNotePin = defineCommand({
  name: "notes.pin",
  permission: null,
  input: z.object({ id: z.uuid(), pinned: z.boolean() }),
  run: async ({ tx, actor }, input) => {
    const [n] = await tx.select().from(notes).where(and(eq(notes.id, input.id), eq(notes.organizationId, actor.organizationId)));
    if (!n) throw notFound("Note");
    assertCan(actor, ENTITY_EDIT[n.entityType] ?? ["customers.edit"]);
    await tx.update(notes).set({ pinned: input.pinned }).where(eq(notes.id, n.id));
  },
});

export async function listNotes(actor: Actor, entity: string, entityId: string) {
  return query(actor, null, (tx) =>
    tx
      .select({ id: notes.id, body: notes.body, pinned: notes.pinned, createdAt: notes.createdAt, authorId: notes.authorId, authorName: user.name })
      .from(notes)
      .leftJoin(user, eq(user.id, notes.authorId))
      .where(and(eq(notes.organizationId, actor.organizationId), eq(notes.entityType, entity), eq(notes.entityId, entityId), isNull(notes.deletedAt)))
      .orderBy(desc(notes.pinned), desc(notes.createdAt)),
  );
}

// ---------- Tasks ----------

export const taskInput = z.object({
  title: z.string().trim().min(1, "Enter a task").max(200),
  description: optText(2000),
  dueAt: z.union([z.iso.datetime({ offset: true }), z.iso.datetime({ local: true }), z.literal(""), z.null()]).optional().transform((v) => (v ? new Date(v) : null)),
  assigneeId: uuidOrNull,
  entityType: z.enum(["customer", "lead", "job", "estimate"]).optional().nullable(),
  entityId: uuidOrNull,
});

export const createTask = defineCommand({
  name: "tasks.create",
  permission: null,
  input: taskInput.extend({ sourceKey: z.string().max(200).optional(), repeat: z.enum(TASK_EVERY_KEYS).nullish() }),
  run: async ({ tx, actor, emit }, input) => {
    const [row] = await tx
      .insert(tasks)
      .values({ organizationId: actor.organizationId, ...input, repeat: repeatFrom(input.repeat, input.dueAt, actor.timezone), assigneeId: input.assigneeId ?? actor.userId, createdBy: actor.userId })
      .onConflictDoNothing({ target: [tasks.organizationId, tasks.sourceKey] })
      .returning({ id: tasks.id });
    if (row) await emit({ type: "task.created", entityType: "task", entityId: row.id, payload: { assigneeId: input.assigneeId ?? actor.userId, title: input.title } });
    return row ?? null;
  },
});

/** A task belongs to whoever it's for and whoever made it; people who can edit the record it's on can manage it too. */
async function assertMyTask(tx: Tx, actor: Actor, id: string) {
  const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.organizationId, actor.organizationId), isNull(tasks.deletedAt)));
  if (!t) throw notFound("Task");
  if (actor.type === "system" || (actor.userId && [t.assigneeId, t.createdBy].includes(actor.userId))) return;
  assertCan(actor, [...((t.entityType && ENTITY_EDIT[t.entityType]) || []), "team.manage"]);
}

export const setTaskDone = defineCommand({
  name: "tasks.setDone",
  permission: null,
  input: z.object({ id: z.uuid(), done: z.boolean() }),
  run: async ({ tx, actor, emit }, input) => {
    await assertMyTask(tx, actor, input.id);
    if (!(await markTask({ tx, actor, emit }, input.id, input.done))) throw notFound("Task");
  },
});

export const stopRepeating = defineCommand({
  name: "tasks.stopRepeating",
  permission: null,
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertMyTask(tx, actor, id);
    await stopTask(tx, actor, id);
  },
});

export const deleteTask = defineCommand({
  name: "tasks.delete",
  permission: null,
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await assertMyTask(tx, actor, input.id);
    await tx.update(tasks).set({ deletedAt: new Date() }).where(and(eq(tasks.id, input.id), eq(tasks.organizationId, actor.organizationId)));
  },
});

export async function listMyOpenTasks(actor: Actor, opts: { dueBefore?: Date; limit?: number } = {}) {
  return query(actor, null, (tx) =>
    tx
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.organizationId, actor.organizationId),
          eq(tasks.assigneeId, actor.userId!),
          isNull(tasks.completedAt),
          isNull(tasks.deletedAt),
          opts.dueBefore ? or(isNull(tasks.dueAt), lte(tasks.dueAt, opts.dueBefore)) : undefined,
        ),
      )
      .orderBy(sql`${tasks.dueAt} asc nulls last`, asc(tasks.createdAt))
      .limit(opts.limit ?? 50),
  );
}

export async function listEntityTasks(actor: Actor, entity: string, entityId: string) {
  return query(actor, null, (tx) =>
    tx
      .select({ task: tasks, assigneeName: user.name })
      .from(tasks)
      .leftJoin(user, eq(user.id, tasks.assigneeId))
      .where(and(eq(tasks.organizationId, actor.organizationId), eq(tasks.entityType, entity), eq(tasks.entityId, entityId), isNull(tasks.deletedAt)))
      .orderBy(sql`${tasks.completedAt} asc nulls first`, sql`${tasks.dueAt} asc nulls last`),
  );
}
