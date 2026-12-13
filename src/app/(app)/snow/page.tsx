import type { Metadata } from "next";
import Link from "next/link";
import { TZDate } from "@date-fns/tz";
import { ChevronLeft, ChevronRight, Route as RouteIcon } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { assignableMembers } from "@/server/domain/jobs";
import { billableSnow, listSnowClients, snowBoard } from "@/server/domain/snow";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { appUrl } from "@/lib/app-url";
import { formatInTz, isIsoDay, shiftIsoDay, todayIso } from "@/lib/dates";
import { seasonOf } from "@/lib/snow";
import { SnowBoard } from "./snow-board";

export const metadata: Metadata = { title: "Snow board" };

export default async function SnowPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const actor = await requirePagePermission("jobs.view");
  const tz = actor.timezone;
  const sp = await searchParams;
  const today = todayIso(tz);
  const date = isIsoDay(sp.date) ? sp.date : today;
  const canManage = can(actor, "customers.edit");
  const canRun = can(actor, "jobs.create") && can(actor, "calendar.schedule");
  const canBill = can(actor, "invoices.create");
  const [clients, board, members, bill] = await Promise.all([
    can(actor, "customers.view") ? listSnowClients(actor) : Promise.resolve([]),
    snowBoard(actor, date),
    canRun ? assignableMembers(actor) : Promise.resolve([]),
    canBill ? billableSnow(actor) : Promise.resolve({ count: 0, totalCents: 0 }),
  ]);
  const [y, m, d] = date.split("-").map(Number);
  const href = (day: string) => `/snow?date=${day}`;
  return (
    <>
      <PageHeader
        title="Snow board"
        description="Your walkway clients and today's storm run. Plan a run, clear the walks, photograph before and after, then invoice."
        actions={
          <>
            <Link href={href(shiftIsoDay(date, -1))} className={buttonVariants({ variant: "secondary", size: "icon" })} aria-label="Previous day">
              <ChevronLeft />
            </Link>
            <span className="px-1 text-[14px] font-medium tabular">{formatInTz(new TZDate(y, m - 1, d, tz), tz, "EEE, MMM d")}</span>
            <Link href={href(shiftIsoDay(date, 1))} className={buttonVariants({ variant: "secondary", size: "icon" })} aria-label="Next day">
              <ChevronRight />
            </Link>
            {can(actor, "calendar.view") && (
              <Link href={`/calendar/route?date=${date}`} className={buttonVariants({ variant: "secondary" })}>
                <RouteIcon /> Plan route
              </Link>
            )}
          </>
        }
      />
      <SnowBoard
        date={date}
        today={today}
        season={seasonOf(date)}
        appUrl={appUrl()}
        clients={clients.map((c) => ({ id: c.id, customerId: c.customerId, name: c.name, contract: c.contract as "per_visit" | "seasonal", priceCents: c.priceCents, what: c.what ?? "", minutes: c.minutes, active: c.active, address: [c.line1, c.city].filter(Boolean).join(", "), billedSeason: c.billedSeason }))}
        stops={board.map((b) => ({ id: b.id, number: b.number, status: b.status, at: b.startsAt ? formatInTz(b.startsAt, tz, "h:mm a") : "", customer: b.customer, phone: b.phone, address: [b.line1, b.city].filter(Boolean).join(", "), totalCents: b.totalCents, token: b.token, before: b.before, after: b.after, invoiced: b.invoiced }))}
        members={members.map((x) => ({ userId: x.userId, name: x.name }))}
        bill={bill}
        canManage={canManage}
        canRun={canRun}
        canBill={canBill}
      />
    </>
  );
}
