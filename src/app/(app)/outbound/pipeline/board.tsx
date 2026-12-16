"use client";
import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Dot } from "@/components/ui/badge";
import { formatMoney } from "@/lib/money";
import { STAGE_INFO, type Stage } from "@/lib/outbound";
import { setStageAction } from "../actions";

type CardData = { id: string; company: string; contactName: string | null; stage: string; setupFeeCents: number; monthlyCents: number; lostReason: string | null };
const COLUMNS: Stage[] = ["contacted", "meeting", "proposal", "won", "lost"];

export function Board({ cards, currency, canEdit }: { cards: CardData[]; currency: string; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const move = (id: string, stage: Stage) =>
    start(async () => {
      const r = await setStageAction(id, stage, stage === "lost" ? { lostReason: "Lost" } : undefined);
      if (r.ok) router.refresh();
      else toast.error(r.message ?? "Couldn't move it.");
    });
  return (
    <div className="-mx-4 flex scroll-pl-4 snap-x gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0">
      {COLUMNS.map((stage) => {
        const col = cards.filter((c) => c.stage === stage);
        const monthly = col.reduce((a, c) => a + c.monthlyCents, 0);
        return (
          <section key={stage} aria-label={STAGE_INFO[stage].label} className="w-[17rem] shrink-0 snap-start sm:w-64">
            <header className="mb-2 flex items-center justify-between gap-2 px-1">
              <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                <Dot color={STAGE_INFO[stage].color} /> {STAGE_INFO[stage].label} <span className="font-normal text-muted-foreground">{col.length}</span>
              </span>
              {monthly > 0 && <span className="text-[12px] text-muted-foreground">{formatMoney(monthly, currency, { showCents: false })}/mo</span>}
            </header>
            <div className="space-y-2">
              {col.length === 0 && <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[12.5px] text-muted-foreground">Nothing here</p>}
              {col.map((c) => (
                <Card key={c.id} className="p-3">
                  <Link href={`/outbound/prospects/${c.id}`} className="block truncate text-[14px] font-medium hover:underline">
                    {c.company}
                  </Link>
                  {c.contactName && <p className="truncate text-[12.5px] text-muted-foreground">{c.contactName}</p>}
                  {(c.monthlyCents > 0 || c.setupFeeCents > 0) && (
                    <p className="mt-1 text-[12.5px] tabular-nums">
                      {formatMoney(c.monthlyCents, currency, { showCents: false })}/mo
                      {c.setupFeeCents > 0 ? ` + ${formatMoney(c.setupFeeCents, currency, { showCents: false })} setup` : ""}
                    </p>
                  )}
                  {stage === "lost" && c.lostReason && <p className="mt-1 text-[12px] text-muted-foreground">{c.lostReason}</p>}
                  {canEdit && (
                    <select
                      aria-label={`Move ${c.company}`}
                      disabled={pending}
                      value={c.stage}
                      onChange={(e) => move(c.id, e.target.value as Stage)}
                      className="mt-2 h-8 w-full rounded-md border border-border-strong bg-surface px-2 text-[12.5px]"
                    >
                      {COLUMNS.map((s) => (
                        <option key={s} value={s}>
                          {STAGE_INFO[s].label}
                        </option>
                      ))}
                    </select>
                  )}
                </Card>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
