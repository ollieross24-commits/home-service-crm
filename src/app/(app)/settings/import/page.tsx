import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { importHistory } from "@/server/domain/imports";
import { ImportFlow } from "./import-flow";

export const metadata: Metadata = { title: "Import data" };

const KIND: Record<string, [string, string]> = { customer: ["customer", "customers"], job: ["job", "jobs"], invoice: ["invoice", "invoices"], expense: ["expense", "expenses"], pin: ["map pin", "map pins"] };
const ORDER = ["customer", "job", "invoice", "expense", "pin"];
const SOURCE: Record<string, string> = { revdek: "RevDek", jobber: "Jobber", file: "a file" };

export default async function ImportPage() {
  const actor = await requirePagePermission("settings.manage");
  const history = await importHistory(actor);
  const bySource = Object.entries(Object.groupBy(history, (h) => h.source));
  return (
    <div className="space-y-4">
      <ImportFlow />
      {bySource.length > 0 && (
        <section className="rounded-lg border border-border bg-surface px-5 py-3.5 text-[13.5px]">
          <h2 className="font-semibold">Brought in so far</h2>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {bySource.map(([src, rows]) => (
              <li key={src}>
                From {SOURCE[src] ?? src}: {rows!
                  .toSorted((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
                  .map((r) => `${r.n} ${KIND[r.kind]?.[r.n === 1 ? 0 : 1] ?? r.kind}`)
                  .join(", ")}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
