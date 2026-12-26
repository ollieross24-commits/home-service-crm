"use client";
import Link from "next/link";
import { Switch } from "@/components/ui/switch";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { CallChoice } from "./use-call-choice";

/** Which phone the dialer uses, and what goes with that choice. */
export function CallWith({ choice, float, setUp, busy }: { choice: CallChoice; float: { support: "yes" | "no" | "other-browser"; wanted: boolean; setWanted: (on: boolean) => void }; /** May connect numbers. */ setUp: boolean; busy: boolean }) {
  const { how, device, numbers, from, setHow, setFrom } = choice;
  return (
    <div className="space-y-2.5 text-small">
      {numbers.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <span className="font-medium">Call with</span>
          <div role="group" aria-label="Call with" className="flex rounded-md bg-surface-2 p-0.5">
            {(["device", "squall"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={how === k} disabled={busy} onClick={() => setHow(k)} className={cn("h-8 rounded px-3 font-medium disabled:opacity-50", how === k ? "bg-surface shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {k === "device" ? device : "Squall"}
              </button>
            ))}
          </div>
        </div>
      )}
      {how === "squall" ? (
        numbers.length > 1 ? (
          <label className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">They see</span>
            <select value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} className="h-9 min-w-0 rounded-md border border-border-strong bg-surface px-2.5 text-body shadow-sm">
              {numbers.map((n) => (
                <option key={n.e164} value={n.e164}>
                  {n.name ? `${formatPhone(n.e164)}, ${n.name}` : formatPhone(n.e164)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-muted-foreground">You talk right here. They see {formatPhone(from)}.</p>
        )
      ) : (
        <>
          {float.support === "yes" && (
            <label className="flex items-center justify-between gap-3">
              <span>
                <span className="block font-medium">Keep Squall on top while I call</span>
                <span className="block text-muted-foreground">A small window with the script and results stays over your phone app.</span>
              </span>
              <Switch checked={float.wanted} onCheckedChange={float.setWanted} />
            </label>
          )}
          {float.support === "other-browser" && <p className="text-muted-foreground">To keep Squall on top while you call, open it in Chrome, Edge or Firefox.</p>}
          {numbers.length === 0 && setUp && (
            <p className="text-muted-foreground">
              Rather talk inside Squall?{" "}
              <Link href="/settings/integrations#calls" className="text-primary hover:underline">
                Import your numbers
              </Link>
            </p>
          )}
        </>
      )}
    </div>
  );
}
