"use client";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Badge, Dot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { forecastByMonth } from "@/lib/outbound";
import { cn } from "@/lib/utils";
import { moveDealAction } from "../crm-actions";
import { DealDialog, type DealLite, type PipelineLite } from "../deal-dialog";
import { PipelineEditor } from "./pipeline-editor";

type Card = DealLite & { company: string; contactName: string | null; ownerName: string | null; since: string };
const END = { won: { name: "Won", color: "#16a34a" }, lost: { name: "Lost", color: "#94a3b8" } } as const;
const selectClass = "h-9 rounded-md border border-border-strong bg-surface px-2.5 text-[13.5px] shadow-sm";

export function Board({ pipelines, pipelineId, deals, owners, ownerId, today, currency, canEdit }: { pipelines: PipelineLite[]; pipelineId: string; deals: Card[]; owners: { id: string; name: string }[]; ownerId: string; today: string; currency: string; canEdit: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [shown, place] = useOptimistic(deals, (cur, m: { id: string; stageId: string; status: string }) => cur.map((d) => (d.id === m.id ? { ...d, ...m } : d)));
  const [over, setOver] = useState<string | null>(null);
  const [open, setOpen] = useState<Card | null>(null);
  const [editing, setEditing] = useState<"this" | "new" | null>(null);
  const [now] = useState(() => Date.now());
  const pipe = pipelines.find((p) => p.id === pipelineId)!;
  const money = (c: number) => formatMoney(c, currency, { showCents: false });
  const months = useMemo(() => forecastByMonth(deals.filter((d) => d.status === "open"), pipe.stages, today), [deals, pipe, today]);
  const nav = (p: string, o: string) => router.push(`/outbound/pipeline?${new URLSearchParams({ p, ...(o ? { owner: o } : {}) })}`);

  /** `to` is a stage id, or "won"/"lost". */
  const move = (d: Card, to: string) => {
    const ended = to === "won" || to === "lost";
    if (ended ? d.status === to : d.status === "open" && d.stageId === to) return;
    if (to === "lost") {
      setOpen(d);
      return;
    }
    start(async () => {
      place({ id: d.id, stageId: ended ? d.stageId : to, status: ended ? to : "open" });
      const r = await moveDealAction(d.prospectId, ended ? { id: d.id, status: to as "won" } : { id: d.id, stageId: to });
      if (!r.ok) toast.error(r.message ?? "Couldn't move it.");
      router.refresh();
    });
  };
  const columns = [...pipe.stages.map((s) => ({ id: s.id, name: s.name, color: s.color, cards: shown.filter((d) => d.status === "open" && d.stageId === s.id) })), ...(["won", "lost"] as const).map((k) => ({ id: k, ...END[k], cards: shown.filter((d) => d.status === k) }))];

  return (
    <>
      <PageHeader
        title="Pipeline"
        description="Drag a deal to its next stage. Won and Lost show the last 30 days."
        actions={
          <>
            {pipelines.length > 1 && (
              <select aria-label="Pipeline" value={pipelineId} onChange={(e) => nav(e.target.value, ownerId)} className={selectClass}>
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {owners.length > 1 && (
              <select aria-label="Owner" value={ownerId} onChange={(e) => nav(pipelineId, e.target.value)} className={selectClass}>
                <option value="">Everyone&apos;s deals</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}
            {canEdit && (
              <>
                <Button variant="secondary" onClick={() => setEditing("this")}>
                  <Settings2 /> Edit stages
                </Button>
                <Button variant="ghost" onClick={() => setEditing("new")}>
                  New pipeline
                </Button>
              </>
            )}
          </>
        }
      />
      {months.length > 0 && (
        <section aria-labelledby="forecast-h" className="mb-5">
          <h2 id="forecast-h" className="text-[14.5px] font-semibold">
            Likely to close
          </h2>
          <p className="mb-2 text-[13px] text-muted-foreground">Each deal counted at its stage&apos;s chance of closing.</p>
          <dl className="flex gap-x-8 gap-y-3 overflow-x-auto pb-1">
            {months.map((m) => (
              <div key={m.key} className="shrink-0">
                <dt className={cn("text-[12.5px]", m.key === "late" ? "text-danger" : "text-muted-foreground")}>
                  {m.label}, {m.count} {m.count === 1 ? "deal" : "deals"}
                </dt>
                <dd className="text-[15px] font-medium tabular-nums">
                  {money(m.monthly)}/mo{m.setup > 0 && <span className="font-normal text-muted-foreground"> and {money(m.setup)} setup</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div className="-mx-4 flex scroll-pl-4 snap-x gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0">
        {columns.map((col) => {
          const monthly = col.cards.reduce((a, c) => a + c.monthlyCents, 0);
          return (
            <section
              key={col.id}
              aria-label={col.name}
              className={cn("w-[17rem] shrink-0 snap-start rounded-lg p-1.5 transition-colors sm:w-64", over === col.id ? "bg-primary-soft" : "bg-transparent")}
              onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(col.id); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === col.id ? null : o)); }}
              onDrop={(e) => { e.preventDefault(); setOver(null); const d = shown.find((x) => x.id === e.dataTransfer.getData("text/deal")); if (d) move(d, col.id); }}
            >
              <header className="mb-2 flex items-center justify-between gap-2 px-1">
                <h2 className="flex min-w-0 items-center gap-2 text-[13.5px] font-semibold">
                  <Dot color={col.color} /> <span className="truncate">{col.name}</span> <span className="font-normal tabular-nums text-muted-foreground">{col.cards.length}</span>
                </h2>
                {monthly > 0 && <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{money(monthly)}/mo</span>}
              </header>
              <ul className="space-y-2">
                {col.cards.length === 0 && <li className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[12.5px] text-muted-foreground">{canEdit ? "Drop a deal here" : "No deals"}</li>}
                {col.cards.map((c) => {
                  const days = Math.floor((now - Date.parse(c.since)) / 86_400_000);
                  const late = c.status === "open" && c.expectedClose && c.expectedClose < today;
                  return (
                    <li key={c.id} draggable={canEdit} onDragStart={(e) => { e.dataTransfer.setData("text/deal", c.id); e.dataTransfer.effectAllowed = "move"; }} className={cn("rounded-lg border border-border bg-surface p-3 shadow-sm", canEdit && "cursor-grab active:cursor-grabbing")}>
                      <Link href={`/outbound/prospects/${c.prospectId}`} className="block truncate text-[14px] font-medium hover:underline" draggable={false}>
                        {c.company}
                      </Link>
                      {(c.name !== c.company || c.contactName) && <p className="truncate text-[12.5px] text-muted-foreground">{c.name !== c.company ? c.name : c.contactName}</p>}
                      {(c.monthlyCents > 0 || c.setupFeeCents > 0) && (
                        <p className="mt-1 text-[13px] tabular-nums">
                          {money(c.monthlyCents)}/mo{c.setupFeeCents > 0 ? ` + ${money(c.setupFeeCents)} setup` : ""}
                        </p>
                      )}
                      {c.status === "open" && (days >= 14 || late) && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {late && <Badge tone="danger">Past its close date</Badge>}
                          {days >= 14 && <Badge tone="warning">{days} days here</Badge>}
                        </div>
                      )}
                      {c.status === "lost" && c.lostReason && <p className="mt-1 text-[12.5px] text-muted-foreground">{c.lostReason}</p>}
                      {canEdit && (
                        <div className="mt-2 flex items-center gap-2">
                          <select aria-label={`Move ${c.company}`} value={c.status === "open" ? c.stageId : c.status} onChange={(e) => move(c, e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-[12.5px] text-muted-foreground">
                            {columns.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </select>
                          <Button size="sm" variant="ghost" onClick={() => setOpen(c)}>
                            Edit
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {open && <DealDialog deal={open} prospectId={open.prospectId} pipelines={pipelines} owners={owners} defaultName={open.company} onClose={() => setOpen(null)} />}
      {editing && <PipelineEditor pipeline={editing === "this" ? pipe : null} canRemove={pipelines.length > 1} onClose={() => setEditing(null)} />}
    </>
  );
}
