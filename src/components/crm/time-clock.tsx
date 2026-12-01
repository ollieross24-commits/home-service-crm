"use client";
import { useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Coffee, LogIn, LogOut, Timer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { breakAction, clockInAction, clockOutAction } from "@/app/(app)/time/actions";

function getLocation(): Promise<{ lat: number; lng: number } | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((r) => navigator.geolocation.getCurrentPosition((p) => r({ lat: p.coords.latitude, lng: p.coords.longitude }), () => r(null), { timeout: 4000, maximumAge: 60000 }));
}

const subscribeClock = (cb: () => void) => {
  const t = setInterval(cb, 30000);
  return () => clearInterval(t);
};
/** Rounded to 30 s so repeated reads between ticks return the same value. */
const clockSnapshot = () => Math.floor(Date.now() / 30000) * 30000;

function fmt(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** Clock in/out with an unpaid-break toggle. Location is captured once at each punch if the person allows it. */
export function TimeClock({ entry }: { entry: { clockInAt: string; breakMinutes: number; breakStartedAt: string | null } | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Elapsed time is computed in the browser only (the server's clock would render different text).
  const now = useSyncExternalStore(subscribeClock, clockSnapshot, () => null);
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string }>) =>
    start(async () => {
      const r = await fn();
      r.ok ? toast.success(r.message) : toast.error(r.message ?? "Failed");
      router.refresh();
    });
  const onBreak = !!entry?.breakStartedAt;
  const worked = entry && now !== null ? now - new Date(entry.clockInAt).getTime() - entry.breakMinutes * 60000 - (onBreak ? now - new Date(entry.breakStartedAt!).getTime() : 0) : 0;
  return (
    <Card className="flex flex-wrap items-center gap-3 p-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className={`flex size-10 items-center justify-center rounded-full ${entry ? (onBreak ? "bg-warning-soft text-warning" : "bg-success-soft text-success") : "bg-surface-2 text-muted-foreground"}`}>
          {onBreak ? <Coffee className="size-5" /> : <Timer className="size-5" />}
        </div>
        <div>
          <p className="text-[14.5px] font-semibold">{entry ? (onBreak ? "On break" : "Clocked in") : "Not clocked in"}</p>
          <p className="text-[12.5px] text-muted-foreground">{entry ? `${now === null ? "…" : fmt(worked)} worked today${entry.breakMinutes ? ` · ${entry.breakMinutes} min break` : ""}` : "Clock in when you start work."}</p>
        </div>
      </div>
      <div className="flex gap-2">
        {!entry && (
          <Button size="lg" loading={pending} onClick={() => run(async () => clockInAction(await getLocation()))}>
            <LogIn /> Clock in
          </Button>
        )}
        {entry && (
          <>
            <Button variant="secondary" size="lg" loading={pending} onClick={() => run(() => breakAction())}>
              <Coffee /> {onBreak ? "End break" : "Break"}
            </Button>
            <Button variant="danger" size="lg" loading={pending} onClick={() => run(async () => clockOutAction(await getLocation()))}>
              <LogOut /> Clock out
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
