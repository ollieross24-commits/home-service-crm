"use client";
import type { TaskEvery } from "@/lib/repeats";
import { RepeatSelect } from "@/components/repeat-select";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Plus } from "lucide-react";
import { toast } from "sonner";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { fmtTz, localInputToIso } from "@/lib/tz-input";
import { createTaskAction, setTaskDoneAction } from "@/app/(app)/crm-actions";

export type DashTask = { id: string; title: string; dueAt: string | null; href: string | null; /** "every month" */ repeat: string | null };

/**
 * The to-do list on the dashboard. Type a task and press Enter; the day chips are optional. Tapping the circle
 * checks a task off. Tasks are the signed-in person's own, so every business and every role gets the same box.
 */
export function MyTasks({ tasks, tz, today, tomorrow }: { tasks: DashTask[]; tz: string; today: string; tomorrow: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<"none" | "today" | "tomorrow" | "pick">("none");
  const [date, setDate] = useState("");
  const [every, setEvery] = useState<TaskEvery | "">("");
  const [gone, setGone] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const now = Date.now();

  const add = () => {
    const t = title.trim();
    if (!t) return;
    const day = due === "today" ? today : due === "tomorrow" ? tomorrow : due === "pick" ? date : "";
    const dueAt = day ? localInputToIso(`${day}T17:00`, tz) : null;
    start(async () => {
      const r = await createTaskAction({ title: t, dueAt, repeat: (dueAt && every) || null }, "/dashboard");
      if (!r.ok) {
        toast.error(r.message ?? "Couldn't add that");
        return;
      }
      setTitle("");
      setDue("none");
      setDate("");
      setEvery("");
      router.refresh();
      input.current?.focus();
    });
  };
  const done = (id: string) => {
    setGone((g) => [...g, id]);
    start(async () => {
      const r = await setTaskDoneAction(id, true, "/dashboard");
      if (!r.ok) {
        setGone((g) => g.filter((x) => x !== id));
        toast.error(r.message ?? "Couldn't check that off");
      } else router.refresh();
    });
  };
  const shown = tasks.filter((t) => !gone.includes(t.id));
  const chip = (k: typeof due, label: string) => (
    <button
      key={k}
      type="button"
      aria-pressed={due === k}
      onClick={() => setDue(due === k ? "none" : k)}
      className="rounded-full border border-border px-2.5 py-1 text-[12px] text-muted-foreground aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
    >
      {label}
    </button>
  );
  return (
    <Card>
      <CardHeader title="To-do" />
      <div className="space-y-2 border-b border-border px-5 py-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="flex items-center gap-2"
        >
          <input
            ref={input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a task, press Enter"
            aria-label="New task"
            maxLength={200}
            className="h-9 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3 text-[14px] shadow-sm outline-none focus:border-primary"
          />
          <button type="submit" disabled={pending || !title.trim()} aria-label="Add task" className="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground disabled:opacity-50">
            <Plus className="size-4" />
          </button>
        </form>
        {title.trim() && (
          <div className="flex flex-wrap items-center gap-1.5">
            {chip("today", "Today")}
            {chip("tomorrow", "Tomorrow")}
            {chip("pick", "Pick a day")}
            {due === "pick" && <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} aria-label="Due date" className="h-7 rounded-md border border-border bg-surface px-2 text-[12.5px]" />}
            {(due === "pick" ? date : due !== "none") && <RepeatSelect value={every} onChange={setEvery} small className="w-auto" />}
          </div>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="px-5 py-4 text-[13.5px] text-muted-foreground">Nothing to do. Add something above.</p>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((t) => {
            const overdue = t.dueAt && new Date(t.dueAt).getTime() < now;
            return (
              <li key={t.id} className="flex items-start gap-3 px-5 py-2 text-[13.5px]">
                <button type="button" onClick={() => done(t.id)} aria-label={`Check off ${t.title}`} className="group mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-border-strong hover:border-primary">
                  <Check className="size-3 text-primary opacity-0 group-hover:opacity-100" />
                </button>
                <div className="min-w-0 flex-1">
                  {t.href ? (
                    <Link href={t.href} className="block truncate hover:underline">
                      {t.title}
                    </Link>
                  ) : (
                    <p className="truncate">{t.title}</p>
                  )}
                  {t.dueAt && (
                    <p className={cn("text-[12px] text-muted-foreground", overdue && "text-danger")}>
                      {overdue && <AlertTriangle className="mr-1 inline size-3" />}Due {fmtTz(t.dueAt, tz, "MMM d, h:mm a")}
                      {t.repeat && `, ${t.repeat}`}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
