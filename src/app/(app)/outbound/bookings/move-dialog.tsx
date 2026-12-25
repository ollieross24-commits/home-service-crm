"use client";
import { useCallback, useState } from "react";
import { SlotPicker } from "@/components/slot-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { WhichOnes } from "@/components/which-ones";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { moveBookingAction, moveSlotsForTeamAction } from "./actions";

export type Moving = { id: string; typeId: string; title: string; startsAt: string; who: string | null; prospectId: string | null; /** How many come after it in the same series. */ after: number };

export function MoveDialog({ m, tz, onClose }: { m: Moving; tz: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [at, setAt] = useState<string | null>(null);
  const [rest, setRest] = useState(false);
  const { id, typeId } = m;
  const load = useCallback((from: string, to: string) => moveSlotsForTeamAction(typeId, from, to, id, rest), [typeId, id, rest]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Move ${m.title}`} description={`Now ${formatInTz(m.startsAt, tz, "EEEE, MMMM d 'at' h:mm a")}. ${m.who ?? "They"} will get an email with the new time.`}>
        <DialogBody>
          <WhichOnes after={m.after} rest={rest} onChange={(v) => { setRest(v); setAt(null); }} />
          <SlotPicker key={String(rest)} load={load} timezone={tz} value={at} onPick={setAt} horizonDays={400} start={m.startsAt} />
          {rest && <p className="text-[13.5px] text-muted-foreground">The others move by as many days, to the same time of day. One that isn&apos;t free then stays where it is.</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button loading={pending} disabled={!at} onClick={() => run(() => moveBookingAction(id, at!, rest, m.prospectId), onClose)}>
            {at ? `Move to ${formatInTz(at, tz, "EEE MMM d, h:mm a")}` : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
