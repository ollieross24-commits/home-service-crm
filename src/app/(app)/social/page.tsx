import type { Metadata } from "next";
import { TZDate } from "@date-fns/tz";
import { addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { socialBoard, socialResults } from "@/server/domain/social";
import { gapsIn, titleOf, wordsFor } from "@/lib/social";
import { isServiceBusiness } from "@/lib/industries";
import { todayIso } from "@/lib/dates";
import { Board, type BoardPost } from "./board";

export const metadata: Metadata = { title: "Social posts" };

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const actor = await requirePagePermission("marketing.view");
  const tz = actor.timezone;
  const today = todayIso(tz);
  const { month: raw } = await searchParams;
  const month = raw && /^20\d{2}-(0[1-9]|1[0-2])$/.test(raw) ? raw : today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const first = new TZDate(y, m - 1, 1, 0, 0, 0, tz);
  const from = startOfWeek(startOfMonth(first));
  const to = addDays(endOfWeek(endOfMonth(first)), 1);
  const days: string[] = [];
  for (let d = from; format(d, "yyyy-MM-dd") < format(to, "yyyy-MM-dd"); d = addDays(d, 1)) days.push(format(d, "yyyy-MM-dd"));
  const [b, results] = await Promise.all([socialBoard(actor, new Date(from.getTime()), new Date(new TZDate(to.getFullYear(), to.getMonth(), to.getDate(), tz).getTime())), socialResults(actor)]);
  const slim = (p: (typeof b.month)[number]): BoardPost => ({
    id: p.id, title: titleOf(p), networks: p.networks, posted: p.networks.filter((n) => p.posted[n]), picture: p.pictures[0] ?? null, at: p.scheduledAt?.toISOString() ?? null, day: p.scheduledAt ? format(new TZDate(p.scheduledAt.getTime(), tz), "yyyy-MM-dd") : null,
    auto: p.auto, repeats: p.repeatWeeks > 0, done: !!p.doneAt, trouble: Object.keys(p.problems).length > 0, blanks: p.networks.some((n) => gapsIn(wordsFor(p, n)).length > 0),
  });
  return (
    <Board
      month={month}
      today={today}
      days={days}
      tz={tz}
      posts={b.month.map(slim)}
      due={b.due.map(slim)}
      ideas={b.ideas.map(slim)}
      any={b.any}
      results={results}
      networks={b.settings.networks}
      service={isServiceBusiness(actor.industries)}
      canEdit={can(actor, "marketing.manage")}
    />
  );
}
