import "server-only";
import { sql } from "drizzle-orm";
import { systemDb, systemSql } from "@/server/db/client";
import { listConsumers, type DomainEventRow } from "./registry";
import "./consumers";

const MAX_ATTEMPTS = 8;
const LOCK_KEY = 727_001;

function backoffMs(attempt: number) {
  return Math.min(60 * 60 * 1000, 30_000 * 2 ** (attempt - 1));
}

export type ProcessSummary = { processed: number; failed: number; skipped: number };

/**
 * Deliver pending domain events to every registered consumer, at most once successfully per (consumer, event).
 * A Postgres advisory lock ensures only one processor runs at a time.
 */
export async function processEvents(opts: { limit?: number } = {}): Promise<ProcessSummary> {
  const db = systemDb();
  const limit = opts.limit ?? 200;
  const summary: ProcessSummary = { processed: 0, failed: 0, skipped: 0 };

  const reserved = await systemSql().reserve();
  try {
    const [{ locked }] = await reserved`select pg_try_advisory_lock(${LOCK_KEY}) as locked`;
    if (!locked) return summary;
    try {
      for (const consumer of listConsumers()) {
        const typeFilter =
          consumer.types === "*" ? sql`true` : sql`e.type in (${sql.join(consumer.types.map((t) => sql`${t}`), sql`, `)})`;
        const rows = await db.execute<DomainEventRow & { attempts: number | null }>(sql`
          select e.id, e.organization_id as "organizationId", e.type, e.entity_type as "entityType", e.entity_id as "entityId",
                 e.payload, e.actor_user_id as "actorUserId", e.occurred_at as "occurredAt", c.attempts
          from domain_events e
          left join event_consumptions c on c.event_id = e.id and c.consumer = ${consumer.name}
          where ${typeFilter}
            and (c.event_id is null or (c.status = 'failed' and c.attempts < ${MAX_ATTEMPTS} and c.next_attempt_at <= now()))
          order by e.occurred_at
          limit ${limit}
        `);
        for (const row of rows) {
          const attempts = (row.attempts ?? 0) + 1;
          try {
            // A raw query gives the time as text. Consumers are promised a Date.
            const res = await consumer.handle({ ...row, occurredAt: new Date(row.occurredAt) });
            const status = res === "skipped" ? "skipped" : "done";
            await db.execute(sql`
              insert into event_consumptions (consumer, event_id, status, attempts, processed_at)
              values (${consumer.name}, ${row.id}, ${status}, ${attempts}, now())
              on conflict (consumer, event_id) do update set status = excluded.status, attempts = excluded.attempts,
                last_error = null, next_attempt_at = null, processed_at = now()
            `);
            if (status === "skipped") summary.skipped++;
            else summary.processed++;
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            const next = new Date(Date.now() + backoffMs(attempts));
            await db.execute(sql`
              insert into event_consumptions (consumer, event_id, status, attempts, last_error, next_attempt_at, processed_at)
              values (${consumer.name}, ${row.id}, 'failed', ${attempts}, ${msg}, ${next.toISOString()}, now())
              on conflict (consumer, event_id) do update set status = 'failed', attempts = excluded.attempts,
                last_error = excluded.last_error, next_attempt_at = excluded.next_attempt_at, processed_at = now()
            `);
            summary.failed++;
          }
        }
      }
    } finally {
      await reserved`select pg_advisory_unlock(${LOCK_KEY})`;
    }
  } finally {
    reserved.release();
  }
  return summary;
}
