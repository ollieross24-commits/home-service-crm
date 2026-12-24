"use client";
import { useId } from "react";
import { Dialog, DialogBody, DialogContent } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { andList } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { setOwnProspectsOnlyAction } from "../actions";

export type Sees = { on: boolean; own: string[]; all: string[] };

/** The switch for whether callers only work with their own prospects, and who that means today. */
export function SeesDialog({ open, onOpenChange, sees }: { open: boolean; onOpenChange: (open: boolean) => void; sees: Sees }) {
  const { pending, run } = useRun();
  const id = useId();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" title="Who sees which prospects">
        <DialogBody>
          <div className="flex items-start gap-3">
            <Switch id={id} checked={sees.on} disabled={pending} onCheckedChange={(on) => run(() => setOwnProspectsOnlyAction(on))} className="mt-0.5" />
            <label htmlFor={id} className="text-[14px] font-medium">
              Callers only see their own prospects
            </label>
          </div>
          <p className="text-[13.5px] leading-6 text-muted-foreground">
            Their own, plus the ones nobody has yet and the ones they have a meeting, an open deal, a to-do or a conversation with. Everything else is out of their lists, search, inbox and alerts.
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-border pt-4 text-[13.5px]">
            <dt className="text-muted-foreground">{sees.on ? "Only their own" : "Would only see their own"}</dt>
            <dd>{sees.own.length ? andList(sees.own) : "Nobody on the team right now"}</dd>
            <dt className="text-muted-foreground">Everything</dt>
            <dd>{andList(sees.all)}</dd>
          </dl>
          <p className="text-[12.5px] leading-5 text-muted-foreground">Whoever may see reports sees every prospect. You choose that with their role, under Team.</p>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
