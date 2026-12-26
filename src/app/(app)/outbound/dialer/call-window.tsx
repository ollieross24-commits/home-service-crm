"use client";
import { PhoneCall, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fillScript } from "@/lib/outbound";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { LogFields, type CallLog } from "../log-panel";
import type { QueueItem, Script } from "./dialer";

type Tab = "opener" | "voicemail" | "objection";
const TABS: { id: Tab; label: string }[] = [
  { id: "opener", label: "Opener" },
  { id: "voicemail", label: "Voicemail" },
  { id: "objection", label: "Objections" },
];

/** The dialer, small enough to sit over a phone app. Menus and dialogs would open on the page behind, so it has none. */
export function CallWindow({ item, left, local, scripts, vars, tab, onTab, log, onSkip, onDial }: { item: QueueItem; left: number; local: string | null; scripts: Script[]; vars: Parameters<typeof fillScript>[1]; tab: Tab; onTab: (tab: Tab) => void; log: CallLog; onSkip: () => void; onDial: (to: { personId?: string; name: string; phone: string }) => void }) {
  const shown = scripts.filter((s) => s.kind === tab);
  return (
    <main className="space-y-4 p-4">
      <header className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-heading font-semibold leading-6">{item.company}</h1>
            <p className="text-small text-muted-foreground">{[item.contactName, item.title].filter(Boolean).join(", ") || "No decision-maker on file"}</p>
            {local && <p className={cn("text-small", item.windowOpen ? "text-muted-foreground" : "text-warning-text")}>{item.windowOpen ? `${local} for them` : `${local} for them, outside office hours`}</p>}
          </div>
          <Button variant="secondary" size="sm" className="shrink-0" onClick={onSkip} disabled={left < 2 || log.pending}>
            <SkipForward /> Skip
          </Button>
        </div>
        {item.phone && (
          <Button className="w-full tabular-nums" onClick={() => onDial({ name: item.company, phone: item.phone! })} aria-label={`Call ${item.company}`}>
            <PhoneCall /> {formatPhone(item.phone)}
          </Button>
        )}
        {item.others.length > 0 && (
          <ul>
            {item.others.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 text-small">
                <span className="min-w-0 truncate text-muted-foreground">{[o.name, o.title].filter(Boolean).join(", ")}</span>
                <Button variant="link" size="sm" className="shrink-0 py-1 tabular-nums" onClick={() => onDial({ personId: o.id, name: `${o.name}, ${item.company}`, phone: o.phone })} aria-label={`Call ${o.name}`}>
                  {formatPhone(o.phone)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </header>

      <section aria-label="Script" className="space-y-2">
        <div role="group" aria-label="Which script" className="flex rounded-md bg-surface-2 p-0.5">
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => onTab(t.id)} className={cn("h-8 flex-1 rounded text-small font-medium", tab === t.id ? "bg-surface shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="max-h-48 space-y-3 overflow-y-auto" tabIndex={0} role="region" aria-label="Script text">
          {shown.length === 0 && <p className="text-body text-muted-foreground">Nothing here yet. Add one under Scripts in Outbound.</p>}
          {shown.map((s) => (
            <div key={s.id}>
              {(tab === "objection" || shown.length > 1) && <p className="mb-0.5 text-small font-medium">{fillScript(s.title, vars)}</p>}
              <p className="whitespace-pre-wrap text-body leading-6">{fillScript(s.body, vars)}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="How did it go?">
        <LogFields log={log} showError />
      </section>
    </main>
  );
}
