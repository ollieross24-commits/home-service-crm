"use client";
import { useEffect, useState } from "react";
import { Grid3x3, Mic, MicOff, PhoneOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/phone";
import { dismissCall, hangUp, isOnCall, pressKey, toggleMute, useSquallCall } from "./squall-call";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="tabular-nums">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>;
}

/**
 * The call going on inside Squall, on every page, so you can look something up without hanging up. On the left of a
 * wide screen: messages pop up on the right, and would cover Hang up.
 */
export function CallBar() {
  const call = useSquallCall();
  const [keys, setKeys] = useState(false);
  const ended = call?.state === "ended";
  const fine = ended && !call.problem;
  useEffect(() => {
    if (!fine) return;
    const t = setTimeout(dismissCall, 3000);
    return () => clearTimeout(t);
  }, [fine]);
  if (!call) return null;
  const on = isOnCall(call);
  return (
    <section aria-label="Call" className="fixed inset-x-3 bottom-[calc(max(env(safe-area-inset-bottom),12px)+76px)] z-40 mx-auto max-w-md rounded-xl border border-border bg-surface p-3 shadow-lg lg:inset-x-auto lg:bottom-6 lg:left-6 lg:mx-0 lg:w-96">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium">{call.name}</p>
          <p className="text-small text-muted-foreground" role="status">
            {call.state === "connecting" && "Connecting"}
            {call.state === "ringing" && `Ringing ${formatPhone(call.phone)}`}
            {call.state === "live" && "On the call"}
            {ended && (call.problem ? "Call stopped" : "Call ended")}
          </p>
        </div>
        {call.state === "live" && call.since && <Clock since={call.since} />}
        {on ? (
          <div className="flex shrink-0 gap-1.5">
            <Button variant="secondary" size="icon" onClick={toggleMute} disabled={call.state !== "live"} aria-pressed={call.muted} aria-label={call.muted ? "Unmute" : "Mute"} className={call.muted ? "border-primary bg-primary-soft text-primary" : undefined}>
              {call.muted ? <MicOff /> : <Mic />}
            </Button>
            <Button variant="secondary" size="icon" onClick={() => setKeys(!keys)} disabled={call.state !== "live"} aria-expanded={keys} aria-label="Keypad">
              <Grid3x3 />
            </Button>
            <Button variant="danger" size="icon" onClick={hangUp} aria-label="Hang up">
              <PhoneOff />
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="icon" onClick={dismissCall} aria-label="Close">
            <X />
          </Button>
        )}
      </div>
      {call.problem && (
        <p role="alert" className="mt-2 text-small text-danger">
          {call.problem}
        </p>
      )}
      {keys && call.state === "live" && (
        <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label="Keypad">
          {KEYS.map((k) => (
            <Button key={k} variant="secondary" size="lg" className="tabular-nums" onClick={() => pressKey(k)}>
              {k}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
