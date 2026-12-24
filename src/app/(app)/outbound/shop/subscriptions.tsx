"use client";
import { useState } from "react";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useRun } from "@/lib/use-run";
import { checkSubscriptionAction, stopSubscriptionAction } from "./actions";

type State = "active" | "late" | "stopping" | "ended" | "paid_off";
type Row = { id: string; orderId: string; name: string; what: string; price: string; made: string | null; state: string; day: string | null };
const BADGE: Record<State, { tone: "success" | "danger" | "warning" | "neutral"; label: string }> = {
  active: { tone: "success", label: "Paying" },
  late: { tone: "danger", label: "Payment failed" },
  stopping: { tone: "warning", label: "Stopping" },
  ended: { tone: "neutral", label: "Ended" },
  paid_off: { tone: "neutral", label: "Paid off" },
};
const when = (r: Row) => (!r.day || r.state === "paid_off" ? null : r.state === "ended" ? `Ended ${r.day}` : r.state === "stopping" ? `Until ${r.day}` : r.state === "late" ? `Was due ${r.day}` : `Next ${r.day}`);

export function Subscriptions({ rows, canEdit }: { rows: Row[]; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [stop, setStop] = useState<Row | null>(null);
  const end = (how: "end" | "now") => run(() => stopSubscriptionAction(stop!.id, how), () => setStop(null));
  return (
    <>
      <Table>
        <THead>
          <TR>
            <TH>Who</TH>
            <TH className="max-sm:hidden">What</TH>
            <TH className="text-right">Pays</TH>
            <TH className="max-sm:hidden" />
            {canEdit && <TH />}
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.id}>
              <TD>
                <Link href={`/outbound/shop/orders/${r.orderId}`} className="font-medium hover:underline">
                  {r.name}
                </Link>
                <p className="text-[12.5px] text-muted-foreground sm:hidden">{r.what}</p>
                {when(r) && <p className="text-[12.5px] text-muted-foreground">{when(r)}</p>}
              </TD>
              <TD className="max-w-80 max-sm:hidden">
                <span className="line-clamp-2">{r.what}</span>
              </TD>
              <TD className="text-right tabular-nums">
                {r.price}
                {r.made && <span className="block text-[12.5px] text-muted-foreground">{r.made}</span>}
                <span className="mt-1 block sm:hidden">
                  <Badge tone={BADGE[r.state as State].tone}>{BADGE[r.state as State].label}</Badge>
                </span>
              </TD>
              <TD className="text-right max-sm:hidden">
                <Badge tone={BADGE[r.state as State].tone}>{BADGE[r.state as State].label}</Badge>
              </TD>
              {canEdit && (
                <TD className="w-10 text-right">
                  {!["ended", "paid_off"].includes(r.state) && (
                    <Dropdown>
                      <DropdownTrigger asChild>
                        <Button variant="ghost" size="icon" disabled={pending} aria-label={`More for ${r.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownTrigger>
                      <DropdownContent>
                        {r.state === "stopping" && <DropdownItem onSelect={() => run(() => stopSubscriptionAction(r.id, "keep"))}>Let it go on after all</DropdownItem>}
                        <DropdownItem onSelect={() => setStop(r)}>Stop it</DropdownItem>
                        <DropdownItem onSelect={() => run(() => checkSubscriptionAction(r.id))}>Check with Stripe now</DropdownItem>
                      </DropdownContent>
                    </Dropdown>
                  )}
                </TD>
              )}
            </TR>
          ))}
        </TBody>
      </Table>
      <Dialog open={!!stop} onOpenChange={(o) => !o && setStop(null)}>
        {stop && (
          <DialogContent size="sm" title={`Stop ${stop.what} for ${stop.name}?`} description="They get an email saying it's stopped, and their card isn't charged again. It doesn't give money back. Do that from the order.">
            <DialogFooter>
              <Button variant="secondary" onClick={() => setStop(null)}>
                Keep it
              </Button>
              <Button variant="danger" loading={pending} onClick={() => end("now")}>
                Stop it now
              </Button>
              {stop.state === "active" && (
                <Button loading={pending} onClick={() => end("end")}>
                  Stop on {stop.day}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
