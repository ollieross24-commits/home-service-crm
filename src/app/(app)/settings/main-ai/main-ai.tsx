"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteMainNoteAction, openInBusinessAction, saveMainNoteAction } from "@/app/(app)/assistant-actions";
import { openAsk } from "@/components/shell/ask-squall";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { mainStarters } from "@/lib/ai-chat";
import { NOTE_MAX } from "@/lib/ai-training";
import { useRun } from "@/lib/use-run";
import type { MainOverview } from "@/server/domain/ai/main";

export function MainAi({ businesses, notes, here }: MainOverview & { here: string }) {
  const { pending, run } = useRun();
  const [v, setV] = useState("");
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Your main AI" description="It covers every business you own: it looks things up, adds up how they're doing, makes changes in them and teaches each one's own AI. Only you can open it, and it knows nothing about anybody else's account." actions={<Button onClick={() => openAsk("main")}>Ask it something</Button>} />
        <CardBody>
          <ul className="flex flex-wrap gap-2">
            {mainStarters.map((s) => (
              <li key={s}>
                <button type="button" onClick={() => openAsk("main", s)} className="min-h-9 rounded-full border border-border px-3 py-1 text-left text-small text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground">
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="The AI of each business" description="Each one only knows its own business and has to be trained for it. Train it yourself, or tell your main AI what to teach it." />
        <ul className="divide-y divide-border">
          {businesses.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body font-medium">
                  <span className="[overflow-wrap:anywhere]">{b.name}</span>
                  {!b.notes && <Badge tone="warning">Not trained yet</Badge>}
                </p>
                <p className="mt-0.5 text-small text-muted-foreground">
                  {b.done} of {b.of} questions answered
                </p>
              </div>
              <Train b={b} here={b.id === here} />
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title="What your main AI keeps in mind" description="Things about you or all your businesses together. What only counts for one business belongs with that business's own AI." />
        <CardBody>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveMainNoteAction(v), () => setV(""));
            }}
          >
            <Input aria-label="Something to keep in mind" maxLength={NOTE_MAX} value={v} onChange={(e) => setV(e.target.value)} placeholder="I do the books on Fridays" />
            <Button type="submit" variant="secondary" loading={pending} disabled={v.trim().length < 2} className="self-start">
              Add
            </Button>
          </form>
        </CardBody>
        {notes.length > 0 && (
          <ul className="divide-y divide-border border-t border-border">
            {notes.map((n) => (
              <li key={n.id} className="flex items-start gap-2 px-5 py-2.5">
                <p className="min-w-0 flex-1 py-1 text-body [overflow-wrap:anywhere]">{n.body}</p>
                <Button size="icon-sm" variant="ghost" className="text-muted-foreground" aria-label={`Delete: ${n.body}`} disabled={pending} onClick={() => run(() => deleteMainNoteAction(n.id))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/** The training page belongs to the open business, so another one is opened first. */
function Train({ b, here }: { b: MainOverview["businesses"][number]; here: boolean }) {
  const [pending, start] = useTransition();
  if (here)
    return (
      <Link href="/settings/ai" aria-label={`Train ${b.name}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
        Train
      </Link>
    );
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={pending}
      aria-label={`Open ${b.name} and train it`}
      onClick={() =>
        start(async () => {
          const r = await openInBusinessAction(b.id, "/settings/ai");
          if (r && !r.ok) toast.error(r.message ?? "That didn't work. Try again.");
        })
      }
    >
      Train
    </Button>
  );
}
