"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Route as RouteIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createRouteAction, resolveReportAction } from "./actions";

const REPORT_LABEL: Record<string, string> = { out_of_stock: "Sold out", lost_money: "Took money", card_reader: "Card reader", not_working: "Not working", rental_issue: "Rental problem", damaged: "Damaged", request: "Product request", other: "Other" };

type Row = { machineId: string; code: string; name: string; kind: string; siteName: string | null; lastVisit: string | null; daysSince: number | null; fillPct: number; estimatedLevel: number; capacity: number; unitsPerDay: number; needs: number; openOutOfStock: number; openIssues: number; slots: number };
type Report = { id: string; machineId: string; code: string; machineName: string; kind: string; product: string | null; slotCode: string | null; message: string | null; refund: boolean; amountCents: number | null; contact: string; at: string };

export function RestockBoard({ rows, reports, canRoute, members, today }: { rows: Row[]; reports: Report[]; canRoute: boolean; members: { userId: string; name: string }[]; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.filter((r) => r.fillPct <= 50 || r.openOutOfStock > 0).map((r) => r.machineId)));
  const [driver, setDriver] = useState("");
  const [date, setDate] = useState(today);
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));
  return (
    <div className="space-y-4">
      {reports.length > 0 && (
        <Card>
          <CardHeader title={`Problem reports · ${reports.length}`} description="Sent by customers who scanned a machine's QR code." />
          <ul className="divide-y divide-border">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-3 px-5 py-3 text-[13.5px]">
                <AlertTriangle className={cn("mt-0.5 size-4", r.refund ? "text-danger" : "text-warning")} />
                <div className="min-w-0 flex-1">
                  <p>
                    <Link href={`/vending/machines/${r.machineId}`} className="font-medium hover:underline">
                      {r.code} · {r.machineName}
                    </Link>{" "}
                    <Badge tone={r.refund ? "danger" : "warning"}>{REPORT_LABEL[r.kind]}</Badge>
                    {r.slotCode && <span className="ml-1 text-muted-foreground">slot {r.slotCode}{r.product ? ` (${r.product})` : ""}</span>}
                  </p>
                  {r.message && <p className="text-muted-foreground">{r.message}</p>}
                  <p className="text-[12px] text-subtle-foreground">
                    {r.at}
                    {r.refund && ` · refund requested${r.amountCents ? ` ${formatMoney(r.amountCents)}` : ""}`}
                    {r.contact && ` · ${r.contact}`}
                  </p>
                </div>
                {canRoute && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={pending}
                    onClick={() => {
                      const note = prompt("How was it resolved?", r.refund ? "Refunded" : "Fixed");
                      if (note !== null)
                        start(async () => {
                          const x = await resolveReportAction(r.id, note);
                          x.ok ? toast.success("Resolved") : toast.error(x.message);
                          router.refresh();
                        });
                    }}
                  >
                    <Check /> Resolve
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <CardHeader
          title="Machines"
          description="Estimated fill is based on each slot's average daily sales. It gets better after a few visits."
          actions={
            canRoute &&
            rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Input type="date" aria-label="Route date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-36" />
                <Select aria-label="Driver" value={driver} onChange={(e) => setDriver(e.target.value)} className="h-8 w-40">
                  <option value="">No driver yet</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  disabled={!picked.size}
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await createRouteAction({ name: `Route ${date}`, date, assignedTo: driver || null, machineIds: rows.filter((x) => picked.has(x.machineId)).map((x) => x.machineId) });
                      if (r && !r.ok) toast.error(r.message);
                    })
                  }
                >
                  <RouteIcon /> Make route ({picked.size})
                </Button>
              </div>
            )
          }
        />
        {rows.length === 0 ? (
          <EmptyState title="No machines out yet" description="Add a machine and put it at a location to see it here." />
        ) : (
          <Table>
            <THead>
              <TR>
                {canRoute && <TH className="w-8" />}
                <TH>Machine</TH>
                <TH className="hidden md:table-cell">Location</TH>
                <TH>Estimated fill</TH>
                <TH className="hidden text-right sm:table-cell">Sells/day</TH>
                <TH className="hidden sm:table-cell">Last visit</TH>
                <TH>Flags</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.machineId}>
                  {canRoute && (
                    <TD>
                      <input type="checkbox" aria-label={`Add ${r.code} to route`} checked={picked.has(r.machineId)} onChange={() => toggle(r.machineId)} className="size-4 accent-[var(--primary)]" />
                    </TD>
                  )}
                  <TD>
                    <Link href={`/vending/machines/${r.machineId}`} className="font-medium hover:underline">
                      {r.code}
                    </Link>
                    <span className="ml-1.5 text-muted-foreground">{r.name}</span>
                  </TD>
                  <TD className="hidden md:table-cell">{r.siteName ?? "—"}</TD>
                  <TD>
                    {r.capacity ? (
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-20 overflow-hidden rounded-full bg-surface-2" role="meter" aria-valuenow={r.fillPct} aria-valuemin={0} aria-valuemax={100} aria-label={`${r.code} fill`}>
                          <div className={cn("h-full", r.fillPct <= 30 ? "bg-danger" : r.fillPct <= 60 ? "bg-warning" : "bg-success")} style={{ width: `${r.fillPct}%` }} />
                        </div>
                        <span className="tabular text-[12.5px]">{r.fillPct}%</span>
                      </div>
                    ) : (
                      <span className="text-[12.5px] text-muted-foreground">{r.kind === "rental_kiosk" ? "Rental kiosk" : "No slots set up"}</span>
                    )}
                  </TD>
                  <TD className="hidden text-right tabular sm:table-cell">{r.unitsPerDay || "—"}</TD>
                  <TD className="hidden sm:table-cell">{r.lastVisit ? `${r.lastVisit} (${Math.round(r.daysSince ?? 0)}d)` : "Never"}</TD>
                  <TD>
                    {r.openOutOfStock > 0 && <Badge tone="danger">Sold out reported</Badge>}
                    {r.openIssues > r.openOutOfStock && <Badge tone="warning">{r.openIssues - r.openOutOfStock} issue(s)</Badge>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
