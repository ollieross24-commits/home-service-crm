import type { Actor } from "@/server/domain/_core/actor";
import { importRows, startImport } from "@/server/domain/outbound";
import { parseCsv } from "@/lib/csv";
import { batches, guessTargets, type Target } from "@/lib/prospect-import";

/** Brings a CSV in the way the import screen does, with the columns it would guess. */
export async function bringIn(actor: Actor, csv: string, o: Partial<Parameters<typeof startImport>[1]> & { columns?: Target[] } = {}) {
  const [head, ...rows] = parseCsv(csv).filter((r) => r.some((c) => c.trim()));
  const { id } = await startImport.orThrow(actor, { name: "list.csv", columns: guessTargets(head, []), ...o });
  let from = 0;
  let counts = null;
  for (const b of batches(rows)) {
    counts = await importRows.orThrow(actor, { id, from, rows: b });
    from += b.length;
  }
  return { id, counts: counts! };
}
