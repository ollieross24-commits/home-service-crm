import { taskWords, type TaskRepeat } from "@/lib/repeats";
import Link from "next/link";
import { Check, Mail, MessageCircle, MessageSquare } from "lucide-react";
import type { TeamMember, Waiting } from "@/server/domain/outbound";
import { RunButton } from "@/components/run-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TimeAgo } from "@/components/ui/time-ago";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { formatInTz } from "@/lib/dates";
import { nothingToAnswerAction } from "./actions";
import { finishTaskAction } from "./crm-actions";
import { GoalsDialog } from "./goals-dialog";

const CHANNEL = { sms: { icon: MessageSquare, label: "Text" }, email: { icon: Mail, label: "Email" }, web: { icon: MessageCircle, label: "Website chat" } } as const;
const ALL_WAITING = `/outbound/prospects?f=${encodeURIComponent(JSON.stringify([{ field: "waiting", op: "yes", value: "" }]))}`;

/** Everybody who wrote and hasn't heard back from a person. Not shown when nobody is waiting. */
export function WaitingCard({ total, people, canEdit, canInbox }: { total: number; people: Waiting[]; canEdit: boolean; canInbox: boolean }) {
  if (!total) return null;
  return (
    <Card>
      <CardHeader
        title="Waiting for an answer"
        description="They wrote, and nobody has answered yet. The longest wait is first."
        actions={
          total > people.length && (
            <Link href={ALL_WAITING} className={buttonVariants({ size: "sm", variant: "ghost" })}>
              See all {total}
            </Link>
          )
        }
      />
      <ul className="divide-y divide-border">
        {people.map((p) => {
          const ch = p.channel && CHANNEL[p.channel];
          // A website chat is answered in the inbox. Texts and emails are answered on the prospect itself.
          const href = p.channel === "web" && canInbox ? `/inbox/${p.conversationId}` : `/outbound/prospects/${p.id}#messages`;
          return (
            <li key={p.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 py-3 sm:flex-nowrap">
              {ch && <ch.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={ch.label} />}
              <div className="min-w-0 flex-1 basis-3/4 sm:basis-0">
                <p className="flex items-baseline justify-between gap-3 text-[14px]">
                  <Link href={`/outbound/prospects/${p.id}`} className="min-w-0 truncate font-medium hover:underline">
                    {p.company}
                  </Link>
                  <span className="shrink-0 text-[12.5px] text-muted-foreground">
                    <TimeAgo date={p.since} strict />
                  </span>
                </p>
                <p className="line-clamp-2 break-words text-[13px] text-muted-foreground">
                  {p.who && p.who !== p.company && <span className="text-foreground">{p.who}: </span>}
                  {p.words || "Nothing to show here. Open them to read it."}
                </p>
              </div>
              <div className="flex shrink-0 gap-1 max-sm:pl-7">
                <Link href={href} className={buttonVariants({ size: "sm", variant: "secondary" })} aria-label={`Answer ${p.company}`}>
                  Answer
                </Link>
                {canEdit && (
                  <RunButton size="sm" variant="ghost" run={nothingToAnswerAction.bind(null, p.id)} aria-label={`Nothing to answer for ${p.company}`}>
                    Done
                  </RunButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const HOW: Record<string, string> = { phone: "By phone", video: "Video call", in_person: "In person" };

/** What somebody has coming up in the next seven days. Not shown when there's nothing. */
export function MeetingsCard({ meetings, tz }: { meetings: { id: string; title: string; startsAt: Date; how: string; prospectId: string | null; company: string | null }[]; tz: string }) {
  if (!meetings.length) return null;
  return (
    <Card>
      <CardHeader
        title="Your next meetings"
        actions={
          <Link href="/outbound/bookings" className={buttonVariants({ size: "sm", variant: "ghost" })}>
            All meetings
          </Link>
        }
      />
      <ul className="divide-y divide-border">
        {meetings.map((m) => (
          <li key={m.id} className="flex items-baseline gap-4 px-5 py-3 text-[14px]">
            <span className="w-32 shrink-0 text-[13px] tabular-nums text-muted-foreground">{formatInTz(m.startsAt, tz, "EEE d, h:mm a")}</span>
            <span className="min-w-0 flex-1">
              {m.prospectId ? (
                <Link href={`/outbound/prospects/${m.prospectId}`} className="block truncate font-medium hover:underline">
                  {m.company}
                </Link>
              ) : (
                <span className="block truncate font-medium">{m.title}</span>
              )}
              <span className="block truncate text-[12.5px] text-muted-foreground">{[m.prospectId ? m.title : null, HOW[m.how]].filter(Boolean).join(", ")}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** To-dos about prospects that are somebody's own. Not shown when there are none. */
export function TodosCard({ todos, now, tz, canEdit }: { todos: { id: string; title: string; dueAt: Date | null; repeat: TaskRepeat | null; prospectId: string; company: string }[]; now: Date; tz: string; canEdit: boolean }) {
  if (!todos.length) return null;
  return (
    <Card>
      <CardHeader title="Your to-dos" description="For prospects, soonest first." />
      <ul className="divide-y divide-border">
        {todos.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{t.title}</p>
              <p className="truncate text-[12.5px] text-muted-foreground">
                <Link href={`/outbound/prospects/${t.prospectId}`} className="hover:underline">
                  {t.company}
                </Link>
                {t.dueAt && <span className={cn(t.dueAt <= now && "text-danger")}>{`, ${t.dueAt <= now ? "was due" : "due"} ${formatInTz(t.dueAt, tz, "MMM d, h:mm a")}`}</span>}
                {t.repeat && `, ${taskWords(t.repeat)}`}
              </p>
            </div>
            {canEdit && (
              <RunButton size="sm" variant="secondary" run={finishTaskAction.bind(null, t.prospectId, t.id)} aria-label={`Done: ${t.title}`}>
                Done
              </RunButton>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

type Goals = { userId: string; name: string; dials: number; meetings: number; monthlyCents: number }[];

/** Everybody's week next to what they're aiming for. */
export function TeamCard({ team, goals, currency, month }: { team: TeamMember[]; goals: Goals | null; currency: string; month: string }) {
  const money = (c: number) => formatMoney(c, currency, { showCents: false });
  const box = (n: number) => (n ? String(n) : "");
  return (
    <Card>
      <CardHeader
        title="The team this week"
        description={team.some((t) => t.monthlyCents) || team.some((t) => t.goal.monthlyCents) ? `Since Monday. New revenue is for ${month}.` : "Since Monday."}
        actions={goals && <GoalsDialog any={team.some((t) => t.goal.dials || t.goal.meetings || t.goal.monthlyCents)} rows={goals.map((g) => ({ userId: g.userId, name: g.name, dials: box(g.dials), meetings: box(g.meetings), monthly: g.monthlyCents ? String(g.monthlyCents / 100) : "" }))} />}
      />
      {team.length === 0 ? (
        <CardBody className="text-[13px] text-muted-foreground">No calls yet this week.</CardBody>
      ) : (
        // One grid for everybody, so the bars line up from person to person.
        <ul className="grid grid-cols-[auto_1fr_auto] gap-x-3 divide-y divide-border">
          {team.map((t) => (
            <li key={t.id} className="col-span-3 grid grid-cols-subgrid gap-y-1.5 px-5 py-3">
              <p className="col-span-3 flex items-baseline justify-between gap-3 text-[13.5px]">
                <span className="truncate font-medium">{t.name}</span>
                <span className="shrink-0 text-[12.5px] text-muted-foreground">{t.connects} {t.connects === 1 ? "connect" : "connects"}</span>
              </p>
              <div className="col-span-3 grid grid-cols-subgrid items-center gap-y-1.5 text-[13px]">
                <Aim label="Dials" now={t.dials} goal={t.goal.dials} show={String} />
                <Aim label="Meetings" now={t.meetings} goal={t.goal.meetings} show={String} />
                {(t.monthlyCents || t.goal.monthlyCents) ? <Aim label="New revenue" now={t.monthlyCents ?? 0} goal={t.goal.monthlyCents} show={money} /> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Aim({ label, now, goal, show }: { label: string; now: number; goal: number; show: (n: number) => string }) {
  const there = goal > 0 && now >= goal;
  return (
    <>
      <span className="text-muted-foreground">{label}</span>
      {goal ? (
        <span className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <span className={cn("block h-full rounded-full", there ? "bg-success" : "bg-primary")} style={{ width: `${Math.min(100, (now / goal) * 100)}%` }} />
        </span>
      ) : (
        <span />
      )}
      <span className="flex items-center justify-end gap-1 tabular-nums">
        {there && <Check className="size-3.5 text-success" aria-label="Goal reached" />}
        {show(now)}
        {goal > 0 && <span className="text-muted-foreground">of {show(goal)}</span>}
      </span>
    </>
  );
}
