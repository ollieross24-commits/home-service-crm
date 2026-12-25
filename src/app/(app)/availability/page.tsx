import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { availabilityGrid } from "@/server/domain/people";
import { listMembers } from "@/server/domain/team";
import { PageHeader } from "@/components/ui/misc";
import { todayIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { MyAvailability, TeamAvailability, type DayState } from "./availability-view";

export const metadata: Metadata = { title: "Availability" };

const shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function lastOfMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<{ month?: string; person?: string; view?: string; week?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const manager = can(actor, "team.view") || can(actor, "team.manage");
  const today = todayIso(actor.timezone);
  const members = manager ? (await listMembers(actor)).filter((m) => m.status === "active") : [];
  // Managers land on the whole team; everyone else on their own calendar.
  const team = manager && sp.view !== "me" && !sp.person;

  if (team) {
    const anchor = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today;
    const week = shift(anchor, -new Date(`${anchor}T12:00:00Z`).getUTCDay());
    const { grid } = await availabilityGrid(actor, { from: week, to: shift(week, 6) });
    return (
      <>
        <PageHeader title="Availability" description="Who can work each day: days people added, their usual week, and time off." />
        <Switcher team />
        <TeamAvailability
          week={week}
          today={today}
          people={members.map((m) => ({ userId: m.userId, name: m.name, color: m.color ?? null }))}
          grid={Object.fromEntries([...grid].map(([u, days]) => [u, Object.fromEntries(days)])) as Record<string, Record<string, DayState>>}
        />
      </>
    );
  }

  const userId = sp.person && manager ? sp.person : actor.userId!;
  const person = userId === actor.userId ? null : members.find((m) => m.userId === userId);
  if (userId !== actor.userId && !person) notFound();
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const { grid, weekly } = await availabilityGrid(actor, { userId, from: `${month}-01`, to: lastOfMonth(month) });
  return (
    <>
      <PageHeader
        title={person ? `${person.name}'s availability` : "When I can work"}
        description={person ? "Days they added, their usual week, and time off." : "Add the days you're free. The office sees them when they plan the schedule."}
      />
      {manager && <Switcher team={false} />}
      <MyAvailability
        key={`${userId}-${month}`}
        month={month}
        today={today}
        days={Object.fromEntries(grid.get(userId) ?? [])}
        weekly={weekly.get(userId) ?? []}
        userId={userId}
        name={person?.name ?? actor.userName}
        self={!person}
      />
    </>
  );
}

function Switcher({ team }: { team: boolean }) {
  const cls = (on: boolean) => cn("rounded-full px-3.5 py-1.5 text-body", on ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:bg-surface-2");
  return (
    <nav className="mb-4 flex gap-1" aria-label="Availability views">
      <Link href="/availability?view=team" className={cls(team)} aria-current={team ? "page" : undefined}>
        Whole team
      </Link>
      <Link href="/availability?view=me" className={cls(!team)} aria-current={!team ? "page" : undefined}>
        My days
      </Link>
    </nav>
  );
}
