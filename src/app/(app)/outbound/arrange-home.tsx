"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/switch";
import { FIRST_LAYOUT, HOME_CARDS, MAX_COUNTED, inColumn, moveCard, type HomeCard, type HomeColumn, type HomeLayout } from "@/lib/outbound-home";
import { useRun } from "@/lib/use-run";
import { saveHomeAction } from "./actions";

type View = { id: string; name: string };

/** Which cards somebody sees on their own Outbound home, and in what order. */
export function ArrangeHome({ layout, views }: { layout: HomeLayout; views: View[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg" variant="secondary">
          <SlidersHorizontal /> Arrange
        </Button>
      </DialogTrigger>
      {open && <Sheet layout={layout} views={views} onDone={() => setOpen(false)} />}
    </Dialog>
  );
}

function Sheet({ layout, views, onDone }: { layout: HomeLayout; views: View[]; onDone: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(layout);
  const show = (k: HomeCard, on: boolean) => setV({ ...v, hidden: on ? v.hidden.filter((x) => x !== k) : [...v.hidden, k] });
  const cards = (column: HomeColumn, title: string) => {
    const keys = inColumn(v, column);
    return (
      <fieldset>
        <legend className="mb-1 text-[13.5px] font-medium">{title}</legend>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {keys.map((k, i) => (
            <li key={k} className="flex min-h-11 items-center gap-1 pl-3 pr-1.5 text-[13.5px]">
              <label className="flex min-w-0 flex-1 items-center gap-2.5 py-2">
                <Checkbox checked={!v.hidden.includes(k)} onCheckedChange={(c) => show(k, c === true)} />
                {HOME_CARDS[k].label}
              </label>
              <Button type="button" size="icon-sm" variant="ghost" disabled={i === 0} aria-label={`Move ${HOME_CARDS[k].label} up`} onClick={() => setV(moveCard(v, k, -1))}>
                <ArrowUp />
              </Button>
              <Button type="button" size="icon-sm" variant="ghost" disabled={i === keys.length - 1} aria-label={`Move ${HOME_CARDS[k].label} down`} onClick={() => setV(moveCard(v, k, 1))}>
                <ArrowDown />
              </Button>
            </li>
          ))}
        </ul>
      </fieldset>
    );
  };
  return (
    <DialogContent title="Arrange your home page" description="Only you see it this way. Your meetings, to-dos and people waiting only show when there are any.">
      <DialogBody>
        <fieldset>
          <legend className="mb-1 text-[13.5px] font-medium">Numbers at the top</legend>
          <div className="divide-y divide-border rounded-lg border border-border text-[13.5px]">
            <label className="flex min-h-11 items-center gap-2.5 px-3">
              <Checkbox checked={!v.hidden.includes("numbers")} onCheckedChange={(c) => show("numbers", c === true)} />
              {HOME_CARDS.numbers.label}
            </label>
            {views.map((x) => {
              const on = v.lists.includes(x.id);
              return (
                <label key={x.id} className="flex min-h-11 items-center gap-2.5 px-3">
                  <Checkbox checked={on} disabled={!on && v.lists.length >= MAX_COUNTED} onCheckedChange={(c) => setV({ ...v, lists: c ? [...v.lists, x.id] : v.lists.filter((id) => id !== x.id) })} />
                  <span className="min-w-0 truncate">How many are on {x.name}</span>
                </label>
              );
            })}
          </div>
          <p className="mt-1.5 text-[12.5px] text-muted-foreground">
            {views.length ? (
              `You can count up to ${MAX_COUNTED} smart lists.`
            ) : (
              <>
                To count your own thing, filter{" "}
                <Link href="/outbound/prospects" className="underline underline-offset-2">
                  Prospects
                </Link>{" "}
                and save it as a smart list. It shows up here.
              </>
            )}
          </p>
        </fieldset>
        {cards("main", "Wide cards")}
        {cards("side", "Narrow cards")}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" className="mr-auto" onClick={() => setV(FIRST_LAYOUT)}>
          Back to the usual
        </Button>
        <Button loading={pending} onClick={() => run(() => saveHomeAction(v), onDone)}>
          Save
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
