import "server-only";
import type { domainEvents } from "@/server/db/schema";

export type DomainEventRow = typeof domainEvents.$inferSelect;

export type Consumer = {
  /** Stable name; stored in event_consumptions. Renaming re-processes history. */
  name: string;
  /** Event types handled; "*" for all. */
  types: string[] | "*";
  /** Must be idempotent: may be retried after partial failure. Return "skipped" when not applicable. */
  handle: (event: DomainEventRow) => Promise<void | "skipped">;
};

const consumers = new Map<string, Consumer>();

export function registerConsumer(c: Consumer) {
  consumers.set(c.name, c);
}

export function listConsumers(): Consumer[] {
  return [...consumers.values()];
}

export function clearConsumersForTests() {
  consumers.clear();
}
