"use client";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Clock, Send } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getLocation } from "@/lib/geolocation";
import { etaMinutes, onMyWayMessage, smsLink } from "@/lib/on-my-way";
import { Button } from "@/components/ui/button";
import { sendOnMyWayAction } from "./actions";

/**
 * "On my way" (with an arrival estimate when the phone's location is already allowed) and "running late".
 * With Quo connected each button texts the customer from the business number when tapped. Without it, each opens
 * the crew member's own messages app with the text written and they tap send.
 */
export function OnMyWayText({ jobId, quo, phone, customerName, techName, company, address, lat, lng }: { jobId: string; quo: boolean; phone: string; customerName: string; techName: string; company: string; address: string | null; lat: number | null; lng: number | null }) {
  const [eta, setEta] = useState<number | null>(null);
  useEffect(() => {
    if (lat == null || lng == null || typeof navigator === "undefined" || !navigator.permissions) return;
    let alive = true;
    const refresh = async () => {
      // Only look when location is already allowed, so opening My day never asks for permission by surprise.
      const perm = await navigator.permissions.query({ name: "geolocation" }).catch(() => null);
      if (perm?.state !== "granted") return;
      const here = await getLocation();
      if (alive && here) setEta(etaMinutes(here, { lat, lng }));
    };
    refresh();
    const id = setInterval(refresh, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [lat, lng]);
  const [pending, start] = useTransition();
  const [sent, setSent] = useState<"" | "omw" | "late">("");
  const send = (late: boolean) =>
    start(async () => {
      const r = await sendOnMyWayAction(jobId, late, eta);
      if (r.ok) {
        setSent(late ? "late" : "omw");
        toast.success(r.message);
      } else toast.error(r.message ?? "The text did not send.");
    });
  const base = { customerName, techName, company, address, etaMinutes: eta };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
      {quo ? (
        <>
          <Button variant="secondary" size="sm" loading={pending} onClick={() => send(false)}>
            <Send /> {sent === "omw" ? "Sent. Text again" : `Text: on my way${eta ? ` (${eta} min)` : ""}`}
          </Button>
          <Button variant="ghost" size="sm" loading={pending} onClick={() => send(true)}>
            <Clock /> {sent === "late" ? "Sent. Text again" : "Running late"}
          </Button>
          <span className="text-caption text-muted-foreground">Sends from your business number when you tap.</span>
        </>
      ) : (
        <>
      <a href={smsLink(phone, onMyWayMessage(base))} className={buttonVariants({ variant: "secondary", size: "sm" })}>
        <Send /> Text: on my way{eta ? ` (${eta} min)` : ""}
      </a>
      <a href={smsLink(phone, onMyWayMessage({ ...base, late: true }))} className={buttonVariants({ variant: "ghost", size: "sm" })}>
        <Clock /> Running late
      </a>
      <span className="text-caption text-muted-foreground">Opens your messages. You tap send.</span>
        </>
      )}
    </div>
  );
}
