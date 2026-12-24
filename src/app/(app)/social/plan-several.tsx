"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { shiftIsoDay } from "@/lib/dates";
import { STARTERS, type Network } from "@/lib/social";
import { useRun } from "@/lib/use-run";
import { planSeveralAction } from "./actions";
import { NetPicker } from "./net";

const short = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

/** Fills a few weeks in one go with ready-made posts. */
export function PlanSeveral({ today, networks, service, onClose }: { today: string; networks: Network[]; service: boolean; onClose: () => void }) {
  const { pending, run } = useRun();
  const [picked, setPicked] = useState<string[]>(STARTERS.slice(0, 6).map((s) => s.key));
  const [nets, setNets] = useState<Network[]>(networks.length ? networks : ["facebook", "google"]);
  const [from, setFrom] = useState(shiftIsoDay(today, 1));
  const [every, setEvery] = useState("3");
  const [time, setTime] = useState("10:00");
  const order = STARTERS.filter((s) => picked.includes(s.key));
  const day = (key: string) => {
    const i = order.findIndex((s) => s.key === key);
    return i < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(from) ? "" : short(shiftIsoDay(from, i * Number(every)));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Plan several posts" description="They land on the calendar with the blanks marked. Fill those in any time before the day." className="sm:max-w-xl">
        <DialogBody className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="First day">
              <Input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Then every">
              <Select value={every} onChange={(e) => setEvery(e.target.value)}>
                {[1, 2, 3, 4, 7, 14].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "Day" : n === 7 ? "Week" : n === 14 ? "2 weeks" : `${n} days`}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="At">
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium">Where</p>
            <NetPicker value={nets} onChange={setNets} />
          </div>
          <fieldset>
            <legend className="mb-1 text-[13px] font-medium">Which posts</legend>
            <ul className="divide-y divide-border">
              {STARTERS.map((s) => (
                <li key={s.key}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
                    <Checkbox checked={picked.includes(s.key)} onCheckedChange={(c) => setPicked((x) => (c ? [...x, s.key] : x.filter((k) => k !== s.key)))} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px]">{s.name}</span>
                      <span className="block text-[12.5px] text-muted-foreground">
                        {s.about}
                        {service && s.link === "quote" ? ", with a link to your quote form" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[12.5px] tabular text-muted-foreground">{day(s.key)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!order.length || !nets.length || !from || !time} onClick={() => run(() => planSeveralAction({ starters: order.map((s) => s.key), networks: nets, from, every: Number(every), time }), onClose)}>
            {`Plan ${order.length} post${order.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
