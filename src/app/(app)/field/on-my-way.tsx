"use client";
import { useEffect, useState } from "react";
import { Clock, Send } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getLocation } from "@/lib/geolocation";
import { etaMinutes, onMyWayMessage, smsLink } from "@/lib/on-my-way";

/**
 * Two links that open the crew member's own messages app with the text written: "on my way" (with an arrival
 * estimate when the phone's location is already allowed) and "running late". Squall sends nothing itself.
 */
export function OnMyWayText({ phone, customerName, techName, company, address, lat, lng }: { phone: string; customerName: string; techName: string; company: string; address: string | null; lat: number | null; lng: number | null }) {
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
  const base = { customerName, techName, company, address, etaMinutes: eta };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
      <a href={smsLink(phone, onMyWayMessage(base))} className={buttonVariants({ variant: "secondary", size: "sm" })}>
        <Send /> Text: on my way{eta ? ` (${eta} min)` : ""}
      </a>
      <a href={smsLink(phone, onMyWayMessage({ ...base, late: true }))} className={buttonVariants({ variant: "ghost", size: "sm" })}>
        <Clock /> Running late
      </a>
      <span className="text-[12px] text-muted-foreground">Opens your messages. You tap send.</span>
    </div>
  );
}
