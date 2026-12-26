import { Fragment, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, PhoneCall, PhoneForwarded } from "lucide-react";
import { outboundHome } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { hourLabel } from "@/lib/outbound";
import { shownIn, type HomeCard } from "@/lib/outbound-home";
import { cn } from "@/lib/utils";
import { AskHome } from "@/components/shell/ask-home";
import { requireOutboundPage } from "./gate";
import { ArrangeHome } from "./arrange-home";
import { MeetingsCard, TeamCard, TodosCard, WaitingCard } from "./home-cards";

export const metadata: Metadata = { title: "Outbound" };

const pct = (n: number) => `${Math.round(n * 100)}%`;

export default async function OutboundHome() {
  const actor = await requireOutboundPage("leads.view");
  const h = await outboundHome(actor);
  const tz = actor.timezone;
  const canDial = can(actor, "leads.edit");
  const max = Math.max(1, ...h.days.map((d) => d.dials));
  const { layout } = h.mine;
  const cards: Partial<Record<HomeCard, ReactNode>> = {
    meetings: <MeetingsCard meetings={h.meetings} tz={tz} />,
    waiting: <WaitingCard {...h.waiting} canEdit={canDial} canInbox={can(actor, "inbox.view")} />,
    todos: <TodosCard todos={h.todos} now={h.now} tz={tz} canEdit={canDial} />,
    callbacks: (
      <Card>
        <CardHeader title="Callbacks" description="People who asked you to call back, soonest first." actions={<CalendarClock className="size-5 text-muted-foreground" aria-hidden />} />
        {h.due.length === 0 ? (
          <CardBody>
            <EmptyState className="py-6" title="No callbacks waiting" description="When someone says call me Thursday, set the time in the dialer and they show up here." />
          </CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {h.due.map((d) => {
              const late = d.nextCallAt && d.nextCallAt <= h.now;
              return (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <Link href={`/outbound/prospects/${d.id}`} className="block truncate text-body font-medium hover:underline">
                      {d.company}
                    </Link>
                    <p className="truncate text-small text-muted-foreground">
                      {[d.contactName, d.phone ? formatPhone(d.phone) : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <Badge tone={late ? "danger" : "info"}>{late ? "Due now" : d.nextCallAt ? formatInTz(d.nextCallAt, tz, "EEE h:mm a") : ""}</Badge>
                  {d.phone && canDial && (
                    <a href={`tel:+1${d.phone}`} className={buttonVariants({ variant: "secondary", size: "sm" })} aria-label={`Call ${d.company}`}>
                      <PhoneCall /> Call
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    ),
    dials: (
      <Card>
        <CardHeader title="Dials, last 7 days" description={h.best ? `Best hour to call so far: ${hourLabel(h.best.hour)} their time (${pct(h.best.rate)} connect over ${h.best.dials} dials).` : "Your best hour to call shows up after a few dozen dials."} />
        <CardBody>
          <div className="flex h-32 items-end gap-2" role="img" aria-label={`Dials per day: ${h.days.map((d) => d.dials).join(", ")}`}>
            {h.days.map((d) => (
              <div key={d.day.toISOString()} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-caption text-muted-foreground">{d.dials || ""}</span>
                <div className="w-full rounded-t bg-primary/80" style={{ height: `${Math.max(3, (d.dials / max) * 88)}px`, opacity: d.dials ? 1 : 0.25 }} />
                <span className="text-caption text-muted-foreground">{formatInTz(d.day, tz, "EEE")}</span>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>
    ),
    pipeline: (
      <Card>
        <CardHeader title="Pipeline" description="What the meetings are worth." />
        <CardBody className="space-y-3">
          <Row label="In meeting or proposal" value={`${h.pipe.open}`} />
          <Row label="Monthly value in play" value={formatMoney(h.pipe.openMonthly, actor.currency, { showCents: false })} />
          <Row label="Won clients" value={`${h.pipe.wonCount}`} />
          <Row label="Recurring revenue won" value={`${formatMoney(h.pipe.wonMonthly, actor.currency, { showCents: false })}/mo`} strong />
          <Row label="Setup fees won" value={formatMoney(h.pipe.wonSetup, actor.currency, { showCents: false })} />
          <Link href="/outbound/pipeline" className={cn(buttonVariants({ variant: "subtle", size: "sm" }), "w-full")}>
            Open the pipeline
          </Link>
        </CardBody>
      </Card>
    ),
    team: <TeamCard team={h.team} goals={h.goals} currency={actor.currency} month={formatInTz(h.now, tz, "MMMM")} />,
  };
  const main = shownIn(layout, "main");
  const side = shownIn(layout, "side");
  const numbers = shownIn(layout, "top").length > 0;
  return (
    <>
      <PageHeader
        title="Outbound"
        description="Dials, connects and meetings. Start the dialer, work your callbacks, then watch the pipeline."
        actions={
          <>
            <ArrangeHome layout={layout} views={h.mine.views} />
            {canDial && (
              <Link href="/outbound/dialer" className={buttonVariants({ size: "lg" })}>
                <PhoneForwarded /> Start dialing{h.pipe.ready ? ` (${h.pipe.ready} ready)` : ""}
              </Link>
            )}
          </>
        }
      />
      <AskHome actor={actor} />
      {(numbers || h.mine.counted.length > 0) && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {numbers && (
            <>
              <Stat label="Dials today" value={h.today.dials} sub={`${h.week.dials} in the last 7 days`} />
              <Stat label="Connect rate" value={h.today.dials ? pct(h.today.connectRate) : "–"} sub={`${h.week.dials ? pct(h.week.connectRate) : "–"} in the last 7 days`} />
              <Stat label="Meetings booked" value={h.today.meetings} sub={`${h.week.meetings} in the last 7 days`} />
              <Stat label="Meetings per 100 dials" value={h.week.dials ? h.week.per100.toFixed(1) : "–"} sub="In the last 7 days" />
            </>
          )}
          {h.mine.counted.map((c) => (
            <Link key={c.id} href={`/outbound/prospects?view=${c.id}`} className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&>*]:h-full [&>*]:transition-colors hover:[&>*]:bg-surface-2/50">
              <Stat label={c.name} value={c.count.toLocaleString("en")} sub={c.count === 1 ? "Prospect on this list" : "Prospects on this list"} />
            </Link>
          ))}
        </div>
      )}
      <div className={cn("grid items-start gap-4", main.length > 0 && side.length > 0 && "lg:grid-cols-3")}>
        {main.length > 0 && <div className={cn("grid min-w-0 gap-4", side.length > 0 && "lg:col-span-2")}>{main.map((k) => <Fragment key={k}>{cards[k]}</Fragment>)}</div>}
        {side.length > 0 && <div className={cn("grid min-w-0 items-start gap-4", main.length === 0 && "lg:grid-cols-2")}>{side.map((k) => <Fragment key={k}>{cards[k]}</Fragment>)}</div>}
      </div>
      {h.pipe.total === 0 && (
        <Card className="mt-4">
          <CardBody>
            <EmptyState
              title="Add your first prospects"
              description="Import a CSV of businesses (company, contact, phone, city, state or province) or add them one at a time, then start the dialer."
              action={
                <Link href="/outbound/prospects" className={buttonVariants({})}>
                  Add prospects
                </Link>
              }
            />
          </CardBody>
        </Card>
      )}
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub: string }) {
  return (
    <Card>
      <CardBody className="py-3.5">
        <p className="text-small text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-figure font-semibold leading-8 tabular-nums">{value}</p>
        <p className="text-caption text-subtle-foreground">{sub}</p>
      </CardBody>
    </Card>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-body">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", strong && "text-title font-semibold")}>{value}</span>
    </div>
  );
}
