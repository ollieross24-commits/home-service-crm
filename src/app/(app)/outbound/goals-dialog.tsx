"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useRun } from "@/lib/use-run";
import { saveGoalsAction, type GoalForm } from "./actions";

type Row = GoalForm & { name: string };
const COLUMNS = [
  { key: "dials", label: "Dials a week", mode: "numeric" },
  { key: "meetings", label: "Meetings a week", mode: "numeric" },
  { key: "monthly", label: "New revenue a month", mode: "decimal" },
] as const;

/** Everybody's goals on one sheet. An empty box means no goal. */
export function GoalsDialog({ rows, any }: { rows: Row[]; any: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">
          {any ? "Change goals" : "Set goals"}
        </Button>
      </DialogTrigger>
      {open && <Sheet rows={rows} onDone={() => setOpen(false)} />}
    </Dialog>
  );
}

function Sheet({ rows, onDone }: { rows: Row[]; onDone: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(rows);
  return (
    <DialogContent title="Goals for the team" description="Leave a box empty for no goal. New revenue is the monthly fees of the deals they win.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveGoalsAction(v.map(({ userId, dials, meetings, monthly }) => ({ userId, dials, meetings, monthly }))), onDone);
        }}
      >
        <DialogBody>
          <div className="grid grid-cols-3 items-end gap-3 text-[12.5px] text-muted-foreground" aria-hidden>
            {COLUMNS.map((c) => (
              <span key={c.key}>{c.label}</span>
            ))}
          </div>
          {v.map((r, i) => (
            <fieldset key={r.userId} className="mt-0">
              <legend className="mb-1.5 text-[13.5px] font-medium">{r.name}</legend>
              <div className="grid grid-cols-3 gap-3">
                {COLUMNS.map((c) => (
                  <Input
                    key={c.key}
                    aria-label={`${c.label}, ${r.name}`}
                    inputMode={c.mode}
                    value={r[c.key]}
                    maxLength={12}
                    onChange={(e) => setV(v.map((x, j) => (j === i ? { ...x, [c.key]: e.target.value } : x)))}
                  />
                ))}
              </div>
            </fieldset>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button type="submit" loading={pending}>
            Save goals
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
