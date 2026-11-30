"use client";
import Link from "next/link";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Magnet, Phone, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNowStrict } from "date-fns";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, Dot } from "@/components/ui/badge";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { LeadForm, type LeadFormOptions } from "./lead-form";
import { importLeadsAction, moveStageAction } from "./actions";

type Lead = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  city: string | null;
  stageId: string;
  stageName: string;
  stageKind: string;
  stageColor: string;
  sourceName: string | null;
  ownerName: string | null;
  estimatedValueCents: number | null;
  servicesInterested: string[];
  customerId: string | null;
  createdAt: string;
  stageChangedAt: string;
  lastContactedAt: string | null;
  openTasks: number;
};
type Stage = { id: string; name: string; color: string; kind: string };

export function LeadsToolbar({ opts, canCreate, canImport, openInitially }: { opts: LeadFormOptions; canCreate: boolean; canImport: boolean; openInitially?: boolean }) {
  const [open, setOpen] = useState(!!openInitially && canCreate);
  const [importOpen, setImportOpen] = useState(false);
  return (
    <>
      {canImport && (
        <Button variant="secondary" onClick={() => setImportOpen(true)}>
          <Upload /> Import
        </Button>
      )}
      {canCreate && (
        <Button onClick={() => setOpen(true)}>
          <Plus /> New lead
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="New lead" size="lg">
          <LeadForm opts={opts} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </>
  );
}

function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [allowDup, setAllowDup] = useState(false);
  const [result, setResult] = useState<{ created: number; skippedDuplicates: number; errors: { row: number; message: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setResult(null);
          setError(null);
        }
      }}
    >
      <DialogContent title="Import leads from CSV" description="Columns like First name, Last name, Email, Phone, Address, City, Source and Notes are recognised automatically.">
        <DialogBody>
          {error && <Alert tone="danger">{error}</Alert>}
          {result ? (
            <Alert tone={result.errors.length ? "warning" : "success"} title={`${result.created} leads imported`}>
              {result.skippedDuplicates > 0 && <p>{result.skippedDuplicates} skipped because they match an existing customer or lead.</p>}
              {result.errors.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {result.errors.slice(0, 10).map((e) => (
                    <li key={e.row}>
                      Row {e.row}: {e.message}
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          ) : (
            <>
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="block w-full text-[13.5px] file:mr-3 file:rounded-md file:border file:border-border-strong file:bg-surface file:px-3 file:py-1.5" aria-label="CSV file" />
              <label className="flex items-center gap-2 text-[13.5px]">
                <Checkbox checked={allowDup} onCheckedChange={(v) => setAllowDup(v === true)} /> Import duplicates too
              </label>
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {result ? "Close" : "Cancel"}
          </Button>
          {!result && (
            <Button
              loading={pending}
              onClick={() => {
                const f = fileRef.current?.files?.[0];
                if (!f) return setError("Choose a CSV file.");
                if (f.size > 5_000_000) return setError("The file is larger than 5 MB.");
                start(async () => {
                  const text = await f.text();
                  const r = await importLeadsAction(text, allowDup);
                  if (r.ok) {
                    setResult(r.data);
                    setError(null);
                    router.refresh();
                  } else setError(r.message);
                });
              }}
            >
              Import
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LeadsBoard({ stages, leads, canEdit }: { stages: Stage[]; leads: Lead[]; canEdit: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [optimistic, move] = useOptimistic(leads, (state, p: { id: string; stageId: string }) => state.map((l) => (l.id === p.id ? { ...l, stageId: p.stageId } : l)));
  const [dragOver, setDragOver] = useState<string | null>(null);

  const doMove = (id: string, stageId: string) => {
    const stage = stages.find((s) => s.id === stageId);
    let reason: string | undefined;
    if (stage?.kind === "lost") reason = prompt("Why was this lead lost? (optional)") ?? undefined;
    start(async () => {
      move({ id, stageId });
      const r = await moveStageAction(id, stageId, reason);
      if (!r.ok) toast.error(r.message ?? "Couldn't move the lead");
      router.refresh();
    });
  };

  if (!leads.length) return <Card><EmptyState icon={<Magnet />} title="No leads here" description="Add a lead, import a list, or connect your quote form." /></Card>;

  return (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      {stages.map((s) => {
        const items = optimistic.filter((l) => l.stageId === s.id);
        const value = items.reduce((sum, l) => sum + (l.estimatedValueCents ?? 0), 0);
        return (
          <section
            key={s.id}
            aria-label={s.name}
            onDragOver={(e) => {
              if (!canEdit) return;
              e.preventDefault();
              setDragOver(s.id);
            }}
            onDragLeave={() => setDragOver((d) => (d === s.id ? null : d))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const id = e.dataTransfer.getData("text/lead");
              const lead = optimistic.find((l) => l.id === id);
              if (lead && lead.stageId !== s.id) doMove(id, s.id);
            }}
            className={cn("flex w-72 shrink-0 flex-col rounded-lg border border-border bg-surface-2/60", dragOver === s.id && "border-primary bg-primary-soft/40")}
          >
            <header className="flex items-center justify-between px-3 py-2.5">
              <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                <Dot color={s.color} /> {s.name}
                <span className="font-normal text-muted-foreground">{items.length}</span>
              </span>
              {value > 0 && <span className="text-[12px] tabular text-muted-foreground">{formatMoney(value, "CAD", { showCents: false })}</span>}
            </header>
            <ul className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
              {items.map((l) => (
                <li
                  key={l.id}
                  draggable={canEdit}
                  onDragStart={(e) => e.dataTransfer.setData("text/lead", l.id)}
                  className="cursor-grab rounded-md border border-border bg-surface p-2.5 shadow-sm active:cursor-grabbing"
                >
                  <Link href={`/leads/${l.id}`} className="block text-[13.5px] font-medium hover:text-primary">
                    {l.displayName}
                  </Link>
                  {(l.addressLine1 || l.city) && <p className="truncate text-[12.5px] text-muted-foreground">{[l.addressLine1, l.city].filter(Boolean).join(", ")}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {l.sourceName && <Badge>{l.sourceName}</Badge>}
                    {l.estimatedValueCents ? <Badge tone="success">{formatMoney(l.estimatedValueCents, "CAD", { showCents: false })}</Badge> : null}
                    {l.customerId && <Badge tone="primary">Customer</Badge>}
                    {l.openTasks > 0 && <Badge tone="warning">{l.openTasks} task{l.openTasks > 1 ? "s" : ""}</Badge>}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11.5px] text-subtle-foreground">
                    <span>{formatDistanceToNowStrict(new Date(l.stageChangedAt))} in stage</span>
                    <span className="flex items-center gap-1">
                      {l.phone && (
                        <a href={`tel:${l.phone}`} aria-label={`Call ${l.displayName}`} className="rounded p-1 hover:bg-surface-2">
                          <Phone className="size-3.5" />
                        </a>
                      )}
                      {canEdit && (
                        <select
                          aria-label={`Move ${l.displayName}`}
                          value={l.stageId}
                          onChange={(e) => doMove(l.id, e.target.value)}
                          className="h-6 rounded border border-border bg-surface px-1 text-[11.5px]"
                        >
                          {stages.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function LeadsTable({ leads }: { leads: Lead[] }) {
  if (!leads.length) return <Card><EmptyState icon={<Magnet />} title="No leads match" /></Card>;
  return (
    <Card>
      <Table>
        <THead>
          <TR>
            <TH>Lead</TH>
            <TH>Stage</TH>
            <TH className="hidden md:table-cell">Source</TH>
            <TH className="hidden lg:table-cell">Owner</TH>
            <TH className="hidden sm:table-cell">Phone</TH>
            <TH className="text-right">Value</TH>
            <TH className="hidden md:table-cell">Created</TH>
          </TR>
        </THead>
        <TBody>
          {leads.map((l) => (
            <TR key={l.id}>
              <TD>
                <Link href={`/leads/${l.id}`} className="font-medium hover:text-primary hover:underline">
                  {l.displayName}
                </Link>
                {(l.addressLine1 || l.city) && <p className="text-[12.5px] text-muted-foreground">{[l.addressLine1, l.city].filter(Boolean).join(", ")}</p>}
              </TD>
              <TD>
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <Dot color={l.stageColor} /> {l.stageName}
                </span>
              </TD>
              <TD className="hidden text-muted-foreground md:table-cell">{l.sourceName ?? "—"}</TD>
              <TD className="hidden text-muted-foreground lg:table-cell">{l.ownerName ?? "—"}</TD>
              <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">{l.phone ? formatPhone(l.phone) : "—"}</TD>
              <TD className="text-right tabular">{l.estimatedValueCents ? formatMoney(l.estimatedValueCents) : "—"}</TD>
              <TD className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{formatDistanceToNowStrict(new Date(l.createdAt), { addSuffix: true })}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}
