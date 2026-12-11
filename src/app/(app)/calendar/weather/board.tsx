"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarDays, CloudOff, MessageSquare, Phone, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { WxChip } from "@/components/crm/weather";
import type { WxView } from "@/lib/weather";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/action-state";
import { moveJobsForWeatherAction, type WeatherMoveData } from "./actions";

export type RainMove = {
  /** New start, ISO. */
  start: string;
  /** "Mon, Dec 14" and "9:00 AM", in the business's time zone. */
  day: string;
  time: string;
  /** Why this time: "2.1 km from #1043 Ann Lee", "3 other jobs that day", "Nothing booked yet". */
  note: string;
  /** The forecast at the new time; null when it's past the end of the forecast. */
  view: WxView | null;
  /** The text proposing this time, for the owner's own phone. */
  text: string;
};

export type RainJob = {
  id: string;
  number: number;
  customer: string;
  /** "Sat, Dec 12 · 9:00 – 11:00 AM". */
  when: string;
  people: string | null;
  view: WxView;
  /** The booked start, ISO, to put a moved job back. */
  start: string;
  /** The booked day, YYYY-MM-DD in the business's time zone. */
  day: string;
  /** E.164, for tel: and sms: links. */
  phone: string | null;
  /** Why it can't be moved from here (it's under way, or starts within the hour). */
  blocked: string | null;
  moves: RainMove[];
  /** A text that asks the customer for a new day, for jobs with no suggestion. */
  askText: string;
};

const smsHref = (phone: string, body: string) => `sms:${phone}?&body=${encodeURIComponent(body)}`;

export function RainDayJobs({ jobs, canMove }: { jobs: RainJob[]; canMove: boolean }) {
  const router = useRouter();
  const [pick, setPick] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [, start] = useTransition();

  const chosen = (j: RainJob) => j.moves[Math.min(pick[j.id] ?? 0, j.moves.length - 1)] ?? null;
  const ready = canMove ? jobs.filter((j) => !j.blocked && chosen(j)) : [];

  function move(list: { job: RainJob; to: string; label: string }[], key: string, onDone?: () => void) {
    setBusy(key);
    start(async () => {
      let r: ActionState;
      try {
        r = await moveJobsForWeatherAction(list.map((m) => ({ id: m.job.id, startsAt: m.to })));
      } catch {
        r = { ok: false, message: "That didn't work. Check your connection and try again.", at: Date.now() };
      }
      setBusy(null);
      const data = r.data as WeatherMoveData | undefined;
      const moved = list.filter((m) => data?.moved.includes(m.job.id));
      const failed = data?.failed ?? [];
      // Undo puts the moved jobs back where they were. It doesn't message anyone either.
      const undo = moved.length
        ? {
            label: "Undo",
            onClick: () =>
              start(async () => {
                const back = await moveJobsForWeatherAction(moved.map((m) => ({ id: m.job.id, startsAt: m.job.start })));
                if (back.ok) toast.success(moved.length === 1 ? `#${moved[0].job.number} is back at its old time` : "Jobs are back at their old times");
                else toast.error("Some jobs couldn't go back. Check the calendar.");
                router.refresh();
              }),
          }
        : undefined;
      if (!data) toast.error(r.message ?? "That didn't work. Try again.");
      else if (!failed.length) toast.success(moved.length === 1 ? `Moved #${moved[0].job.number} to ${moved[0].label}` : `Moved ${moved.length} jobs`, { action: undo, duration: 8000 });
      else {
        const first = failed[0];
        const num = list.find((m) => m.job.id === first.id)?.job.number;
        const head = moved.length ? `Moved ${moved.length} of ${list.length}. ` : "";
        toast.error(`${head}#${num} couldn't move: ${first.message}`, { action: undo, duration: 10000 });
      }
      if (moved.length) onDone?.();
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader
        title={jobs.length === 1 ? "1 job in bad weather" : `${jobs.length} jobs in bad weather`}
        description={canMove ? "Pick a better time for each, then let the customer know." : "Ask the office to move these, or call the customer."}
        actions={
          ready.length > 1 ? (
            <Button size="sm" onClick={() => setConfirmAll(true)} disabled={busy !== null}>
              <CalendarClock /> Move all {ready.length}
            </Button>
          ) : null
        }
      />
      <ul className="divide-y divide-border">
        {jobs.map((j) => {
          const c = chosen(j);
          const text = c ? c.text : j.askText;
          return (
            <li key={j.id} className="px-4 py-4 sm:px-5" aria-busy={busy === j.id || busy === "all" || undefined}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/jobs/${j.id}`} className="font-medium hover:text-primary hover:underline">
                    <span className="text-muted-foreground tabular">#{j.number}</span> {j.customer}
                  </Link>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">{j.when}</p>
                  {j.people && (
                    <p className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                      <UserRound className="size-3 shrink-0" aria-hidden />
                      <span className="sr-only">With </span>
                      <span className="truncate">{j.people}</span>
                    </p>
                  )}
                </div>
                <WxChip view={j.view} />
              </div>
              <p className="mt-1 text-[12.5px] font-medium text-danger">{j.view.verdict.reasons.join(" · ")}</p>

              {j.blocked ? (
                <p className="mt-3 text-[13px] text-muted-foreground">{j.blocked}</p>
              ) : j.moves.length ? (
                <fieldset className="mt-3">
                  <legend className="mb-1.5 text-[12px] font-medium text-muted-foreground">Better times</legend>
                  <div className="grid gap-1.5 sm:grid-cols-3">
                    {j.moves.map((m, i) => (
                      <label
                        key={m.start}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 transition-colors hover:bg-surface-2",
                          "has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        )}
                      >
                        <input
                          type="radio"
                          name={`move-${j.id}`}
                          value={m.start}
                          className="sr-only"
                          checked={(pick[j.id] ?? 0) === i}
                          onChange={() => setPick((p) => ({ ...p, [j.id]: i }))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium">
                            {m.day} · <span className="tabular">{m.time}</span>
                          </span>
                          <span className="block truncate text-[12px] text-muted-foreground">{m.note}</span>
                        </span>
                        {m.view ? (
                          <WxChip view={m.view} />
                        ) : (
                          <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-2 text-[11.5px] text-muted-foreground" title="Too far out for a forecast yet">
                            <CloudOff className="size-3" aria-hidden /> No forecast
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : canMove ? (
                <p className="mt-3 text-[13px] text-muted-foreground">No open time with better weather in the next 10 days. Pick one on the calendar.</p>
              ) : null}

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {canMove && !j.blocked && c && (
                  <Button size="sm" disabled={busy !== null} onClick={() => move([{ job: j, to: c.start, label: `${c.day} at ${c.time}` }], j.id)}>
                    <CalendarClock /> {busy === j.id ? "Moving…" : `Move to ${c.day.split(",")[0]} ${c.time}`}
                  </Button>
                )}
                {canMove && !j.blocked && !c && (
                  <Link href={`/calendar?view=week&date=${j.day}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                    <CalendarDays /> Calendar
                  </Link>
                )}
                {j.phone && (
                  <>
                    <a href={`tel:${j.phone}`} className={buttonVariants({ size: "sm", variant: "secondary" })} aria-label={`Call ${j.customer}`}>
                      <Phone /> Call
                    </a>
                    <a href={smsHref(j.phone, text)} className={buttonVariants({ size: "sm", variant: "secondary" })} aria-label={`Text ${j.customer}`}>
                      <MessageSquare /> Text
                    </a>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog open={confirmAll} onOpenChange={setConfirmAll}>
        <DialogContent title={`Move ${ready.length} jobs?`} description="Each job keeps its people and length. Customers aren't messaged, so let them know yourself.">
          <DialogBody>
            <ul className="space-y-2 text-[13px]">
              {ready.map((j) => {
                const c = chosen(j)!;
                return (
                  <li key={j.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate">
                      <span className="text-muted-foreground tabular">#{j.number}</span> {j.customer}
                    </span>
                    <span className="shrink-0 font-medium tabular">
                      {c.day} · {c.time}
                    </span>
                  </li>
                );
              })}
            </ul>
          </DialogBody>
          <DialogFooter>
            <DialogClose className={buttonVariants({ variant: "secondary" })}>Cancel</DialogClose>
            <Button
              disabled={busy !== null}
              onClick={() =>
                move(
                  ready.map((j) => {
                    const c = chosen(j)!;
                    return { job: j, to: c.start, label: `${c.day} at ${c.time}` };
                  }),
                  "all",
                  () => setConfirmAll(false),
                )
              }
            >
              {busy === "all" ? "Moving…" : `Move ${ready.length} jobs`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
