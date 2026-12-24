"use client";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { importSummary, type ImportCounts } from "@/lib/prospect-import";
import type { ActionState } from "@/lib/action-state";
import { useRun } from "@/lib/use-run";
import { undoImportAction } from "../../crm-actions";

type Past = { id: string; name: string; at: string; who: string | null; list: string | null; counts: ImportCounts & { removed?: number }; undone: boolean };

/** Thousands of people go in several requests. */
async function undoAll(id: string, added: number): Promise<ActionState> {
  for (let after: string | null = null; ; ) {
    const r = await undoImportAction(id, after);
    if (!r.ok) return r;
    const { removed, next } = r.data as { removed: number; next: string | null };
    after = next;
    if (!next) return { ...r, message: undoneWords(added, removed) };
  }
}
const undoneWords = (added: number, removed: number) => {
  const kept = added - removed;
  return `Undone. ${removed.toLocaleString("en-CA")} removed${kept > 0 ? `, ${kept.toLocaleString("en-CA")} kept because something happened with them since` : ""}`;
};

export function PastImports({ items, canUndo }: { items: Past[]; canUndo: boolean }) {
  const { pending, run } = useRun();
  if (!items.length) return null;
  return (
    <Card>
      <CardHeader title="Earlier imports" />
      <ul className="divide-y divide-border">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-[13.5px]">
            <span className="min-w-0 flex-1 basis-64">
              <span className="block break-words font-medium">{i.name}</span>
              <span className="block text-[12.5px] text-muted-foreground">{[i.at, i.who, i.list ? `into ${i.list}` : null].filter(Boolean).join(", ")}</span>
              <span className="block text-[12.5px]">{i.undone ? undoneWords(i.counts.added, i.counts.removed ?? 0) : importSummary(i.counts).join(", ")}</span>
            </span>
            {canUndo && !i.undone && i.counts.added > 0 && (
              <Button
                size="sm"
                variant="secondary"
                loading={pending}
                aria-label={`Undo ${i.name}`}
                onClick={() => confirm(`Remove the prospects "${i.name}" added? Anybody you've called, written to or changed since stays, and blanks it filled in stay filled in.`) && run(() => undoAll(i.id, i.counts.added))}
              >
                Undo
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
