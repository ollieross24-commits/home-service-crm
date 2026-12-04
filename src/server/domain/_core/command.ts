import "server-only";
import { z } from "zod";
import { withSystemTenant, withTenant, type Tx } from "@/server/db/client";
import { domainEvents } from "@/server/db/schema";
import type { Permission } from "@/server/auth/permissions";
import { assertCan, type Actor } from "./actor";
import { DomainError, type Result, type FieldErrors } from "./errors";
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
    const out = await runner({ organizationId: actor.organizationId, userId: actor.userId }, (tx) =>
      def.run(makeContext(actor, tx, emitted), input),
    );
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
  return runner({ organizationId: actor.organizationId, userId: actor.userId }, fn);
}
