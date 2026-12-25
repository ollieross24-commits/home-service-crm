import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";

const START: Record<string, number> = { proposal: 101, estimate: 1001, job: 1001, invoice: 1001, plan: 101 };

/** Atomically allocate the next number in a per-organization sequence (gap-free within committed transactions). */
export async function nextNumber(tx: Tx, organizationId: string, key: string): Promise<number> {
  const start = START[key] ?? 1;
  const rows = await tx.execute<{ value: number }>(sql`
    insert into number_sequences (organization_id, key, next_value) values (${organizationId}, ${key}, ${start + 1})
    on conflict (organization_id, key) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 as value
  `);
  return Number(rows[0].value);
}
