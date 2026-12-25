import "server-only";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { withSystemTenant, withTenant, type Tx } from "@/server/db/client";
import { domainEvents } from "@/server/db/schema";
import type { Permission } from "@/server/auth/permissions";
import { assertCan, type Actor } from "./actor";
import { DomainError, notFound, precondition, type Result, type FieldErrors } from "./errors";
import { scheduleEventProcessing } from "@/server/events/schedule";

export type EmitInput = {
  type: string;
  entityType?: string;
  entityId?: string;
  payload?: Record<string, unknown>;
};

export type CommandContext = {
  actor: Actor;
  tx: Tx;
  /** Record a domain event in the same transaction (transactional outbox). */
  emit: (e: EmitInput) => Promise<void>;
};

type CommandDef<S extends z.ZodType, O> = {
  name: string;
  permission: Permission | Permission[] | null;
  input: S;
  run: (ctx: CommandContext, input: z.output<S>) => Promise<O>;
};

export type Command<S extends z.ZodType, O> = {
  name: string;
  (actor: Actor, raw: z.input<S>): Promise<Result<O>>;
  /** Throws instead of returning a Result. Useful inside other commands and tests. */
  orThrow: (actor: Actor, raw: z.input<S>) => Promise<O>;
  /** Run inside an existing transaction (composition). Does not re-check the outer actor's permission. */
  inTx: (ctx: CommandContext, raw: z.input<S>) => Promise<O>;
};

export function zodFieldErrors(err: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

export function toResult(e: unknown): Result<never> {
  if (e instanceof DomainError) {
    return { ok: false, error: { code: e.code, message: e.message, fieldErrors: e.fieldErrors } };
  }
  if (e instanceof z.ZodError) {
    return { ok: false, error: { code: "VALIDATION", message: "Please check the highlighted fields.", fieldErrors: zodFieldErrors(e) } };
  }
  const pg = e as { code?: string; constraint_name?: string; message?: string };
  if (pg?.code === "23505") {
    return { ok: false, error: { code: "CONFLICT", message: "That already exists." } };
  }
  if (pg?.code === "23P01") {
    return { ok: false, error: { code: "CONFLICT", message: "That time overlaps with another booking." } };
  }
  if (pg?.code === "42501") {
    return { ok: false, error: { code: "FORBIDDEN", message: "You don't have access to that record." } };
  }
  console.error(e);
  return { ok: false, error: { code: "INTERNAL", message: "Something went wrong. Nothing was saved." } };
}

/** Every id somewhere in what a command was given. */
function idsIn(v: unknown, found = new Set<string>()): Set<string> {
  if (typeof v === "string") {
    // Any way of writing one that Postgres reads as an id: with or without dashes, capitals or braces.
    const bare = v.trim().replace(/[{}-]/g, "").toLowerCase();
    if (/^[0-9a-f]{32}$/.test(bare)) found.add(bare);
  } else if (Array.isArray(v)) for (const x of v) idsIn(x, found);
  else if (v && typeof v === "object" && !(v instanceof Date)) for (const x of Object.values(v)) idsIn(x, found);
  return found;
}

/**
 * Somebody who only works with their own prospects can't change another one, or anything attached to it: no id of it
 * gets in, whichever command it's given to. What they read is already limited by the database.
 */
export async function assertTheirs(tx: Tx, actor: Pick<Actor, "ownProspectsOnly" | "userId">, input: unknown, message?: string) {
  if (!actor.ownProspectsOnly || !actor.userId) return;
  const ids = [...idsIn(input)];
  if (!ids.length) return;
  const [r] = await tx.execute<{ hidden: boolean }>(sql`select app_not_theirs(${actor.userId}, ${`{${ids.join(",")}}`}::uuid[]) as hidden`);
  if (r.hidden) throw message ? precondition(message) : notFound("Prospect");
}

/** A part of a query that has to count everybody's to be right, such as which times are taken. Give back numbers, not names. */
export async function countingEverybody<T>(tx: Tx, actor: Pick<Actor, "ownProspectsOnly" | "userId">, fn: () => Promise<T>): Promise<T> {
  if (!actor.ownProspectsOnly) return fn();
  await tx.execute(sql`select set_config('app.only_mine', '', true)`);
  const out = await fn();
  await tx.execute(sql`select set_config('app.only_mine', ${actor.userId ?? ""}, true)`);
  return out;
}

function makeContext(actor: Actor, tx: Tx, emitted: { count: number }): CommandContext {
  return {
    actor,
    tx,
    emit: async (e) => {
      await tx.insert(domainEvents).values({
        organizationId: actor.organizationId,
        type: e.type,
        entityType: e.entityType,
        entityId: e.entityId,
        payload: e.payload ?? {},
        actorUserId: actor.userId,
      });
      emitted.count++;
    },
  };
}

export function defineCommand<S extends z.ZodType, O>(def: CommandDef<S, O>): Command<S, O> {
  const orThrow = async (actor: Actor, raw: z.input<S>): Promise<O> => {
    if (def.permission) assertCan(actor, def.permission);
    const input = def.input.parse(raw);
    // Past the free trial without a plan, most changes wait for a subscription (see billing/gate).
    await (await import("../billing/gate")).assertPlanAllows(actor, def.name, input);
    const emitted = { count: 0 };
    const runner = actor.type === "system" ? withSystemTenant : withTenant;
    const out = await runner({ organizationId: actor.organizationId, userId: actor.userId }, async (tx) => {
      await assertTheirs(tx, actor, input);
      return def.run(makeContext(actor, tx, emitted), input);
    });
    if (emitted.count > 0) scheduleEventProcessing();
    return out;
  };
  const cmd = (async (actor: Actor, raw: z.input<S>): Promise<Result<O>> => {
    try {
      return { ok: true, data: await orThrow(actor, raw) };
    } catch (e) {
      return toResult(e);
    }
  }) as Command<S, O>;
  Object.defineProperty(cmd, "name", { value: def.name });
  cmd.orThrow = orThrow;
  cmd.inTx = async (ctx, raw) => def.run(ctx, def.input.parse(raw));
  return cmd;
}

/** Read-only, permission-checked, tenant-scoped query helper. */
export async function query<T>(actor: Actor, permission: Permission | Permission[] | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (permission) assertCan(actor, permission);
  const runner = actor.type === "system" ? withSystemTenant : withTenant;
  return runner({ organizationId: actor.organizationId, userId: actor.userId, onlyMine: actor.ownProspectsOnly }, fn);
}
