"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreditCard, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { CopyField } from "../settings/quote-form/copy-field";
import { rotateFeedTokenAction } from "./actions";

export type LiveSale = { id: string; at: string; cents: number; machineId: string; machine: string; site: string | null; source: string };

/** Card sales that came straight from readers on the machines: today's total and the latest few. */
export function LiveSales(p: { todayCents: number; todayCount: number; recent: LiveSale[]; linkedReaders: number; feedUrl: string | null; canManage: boolean }) {
  const [setup, setSetup] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  // Re-read the totals every 15 seconds while the tab is open and a reader is linked, so a tapped card appears without a reload.
  useEffect(() => {
    if (!p.linkedReaders) return;
    const tick = () => document.visibilityState === "visible" && router.refresh();
    const id = setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [p.linkedReaders, router]);
  const rotate = () =>
    start(async () => {
      if (p.feedUrl && !confirm("Make a new feed URL? The old one stops working, so update it wherever you pasted it.")) return;
      const r = await rotateFeedTokenAction();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "Couldn't do that");
    });
  return (
    <Card>
      <CardHeader
        title="Live card sales"
        description={p.linkedReaders ? `${p.linkedReaders} ${p.linkedReaders === 1 ? "reader" : "readers"} linked. Sales show up here the moment a card is tapped.` : "Link a card reader to a machine and its sales come in on their own."}
        actions={
          p.canManage && (
            <Button size="sm" variant="ghost" onClick={() => setSetup((v) => !v)} aria-expanded={setup}>
              {setup ? "Done" : "Connect readers"}
            </Button>
          )
        }
      />
      <CardBody className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
        <div className="flex items-center gap-3 sm:min-w-44 sm:flex-col sm:items-start sm:gap-1">
          <span className="relative flex size-2.5" aria-hidden>
            {p.linkedReaders > 0 && <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />}
            <span className={`relative inline-flex size-2.5 rounded-full ${p.linkedReaders ? "bg-success" : "bg-border"}`} />
          </span>
          <div>
            <p className="text-[28px] font-semibold leading-none tabular">{formatMoney(p.todayCents)}</p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              today, {p.todayCount} {p.todayCount === 1 ? "sale" : "sales"}
            </p>
          </div>
        </div>
        {p.recent.length === 0 ? (
          <p className="text-[13.5px] text-muted-foreground">No card sales in the last week yet.</p>
        ) : (
          <ul className="divide-y divide-border text-[13.5px]">
            {p.recent.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2">
                <CreditCard className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <Link href={`/vending/machines/${s.machineId}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block truncate">
                    {s.machine}
                    {s.site && <span className="text-muted-foreground"> at {s.site}</span>}
                  </span>
                  <span className="block text-[12px] text-muted-foreground">{s.at}</span>
                </Link>
                <span className="w-16 shrink-0 text-right font-medium tabular">{formatMoney(s.cents)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {setup && (
        <CardBody className="space-y-4 border-t border-border text-[13.5px]">
          <div className="space-y-1">
            <p className="font-semibold">Stripe Terminal</p>
            <p className="text-muted-foreground">
              Take card payments on the Stripe account connected under Payments. On each machine, put the reader ID (it starts with <code>tmr_</code>, find it in Stripe under Terminal → Readers) in <em>Card reader ID</em>. That&apos;s it.
            </p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold">Nayax, Cantaloupe and other platforms</p>
            <p className="text-muted-foreground">
              Have the platform (or a Zapier or Make step) post each sale to this URL as JSON: <code>{`{"reader": "device ID", "amount_cents": 275, "id": "their transaction ID"}`}</code>. Use <code>&quot;machine&quot;: &quot;VM-0003&quot;</code> instead of reader if it can&apos;t send the device ID. Keep the URL private.
            </p>
            {p.feedUrl ? <CopyField label="Sales feed URL" value={p.feedUrl} /> : null}
            <Button size="sm" variant="secondary" onClick={rotate} loading={pending}>
              <RefreshCw /> {p.feedUrl ? "Make a new URL" : "Make my feed URL"}
            </Button>
          </div>
        </CardBody>
      )}
    </Card>
  );
}
