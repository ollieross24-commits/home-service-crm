import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, PhoneCall, PhoneForwarded, Trophy } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { requireOutboundPage } from "./gate";

export const metadata: Metadata = { title: "Outbound" };

const pct = (n: number) => `${Math.round(n * 100)}%`;

export default async function OutboundHome() {
  const actor = await requireOutboundPage("leads.view");
  const h = await outboundHome(actor);
  const tz = actor.timezone;
  const canDial = can(actor, "leads.edit");
  const max = Math.max(1, ...h.days.map((d) => d.dials));
  return (
    <>
      <PageHeader
        title="Outbound"
        description="Dials, connects and meetings. Start the dialer, work your callbacks, then watch the pipeline."
        actions={
          canDial && (
            <Link href="/outbound/dialer" className={buttonVariants({ size: "lg" })}>
              <PhoneForwarded /> Start dialing{h.pipe.ready ? ` (${h.pipe.ready} ready)` : ""}
            </Link>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Dials today" value={h.today.dials} sub={`${h.week.dials} this week`} />
        <Stat label="Connect rate" value={h.today.dials ? pct(h.today.connectRate) : "–"} sub={`${h.week.dials ? pct(h.week.connectRate) : "–"} this week`} />
        <Stat label="Meetings booked" value={h.today.meetings} sub={`${h.week.meetings} this week`} />
        <Stat label="Meetings per 100 dials" value={h.week.dials ? h.week.per100.toFixed(1) : "–"} sub="Last 7 days" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Callbacks" description="People who asked you to call back, soonest first." actions={<CalendarClock className="size-5 text-muted-foreground" aria-hidden />} />
          {h.due.length === 0 ? (
            <CardBody>
              <EmptyState title="No callbacks waiting" description="When someone says call me Thursday, set the time in the dialer and they show up here." />
            </CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {h.due.map((d) => {
                const late = d.nextCallAt && d.nextCallAt <= h.now;
                return (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/outbound/prospects/${d.id}`} className="block truncate text-[14px] font-medium hover:underline">
                        {d.company}
                      </Link>
                      <p className="truncate text-[12.5px] text-muted-foreground">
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
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Dials, last 7 days" description={h.best ? `Best hour to call so far: ${hourLabel(h.best.hour)} their time (${pct(h.best.rate)} connect over ${h.best.dials} dials).` : "Your best hour to call shows up after a few dozen dials."} />
          <CardBody>
            <div className="flex h-32 items-end gap-2" role="img" aria-label={`Dials per day: ${h.days.map((d) => d.dials).join(", ")}`}>
              {h.days.map((d) => (
                <div key={d.day.toISOString()} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[12px] text-muted-foreground">{d.dials || ""}</span>
                  <div className="w-full rounded-t bg-primary/80" style={{ height: `${Math.max(3, (d.dials / max) * 88)}px`, opacity: d.dials ? 1 : 0.25 }} />
                  <span className="text-[12px] text-muted-foreground">{formatInTz(d.day, tz, "EEE")}</span>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="This week by caller" actions={<Trophy className="size-5 text-muted-foreground" aria-hidden />} />
          {h.reps.length === 0 ? (
            <CardBody className="text-[13px] text-muted-foreground">No calls yet this week.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {h.reps.map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {r.dials} dials · {r.connects} connects · {r.meetings} mtgs
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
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
        <p className="text-[12.5px] text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-[26px] font-semibold leading-8 tabular-nums">{value}</p>
        <p className="text-[12px] text-subtle-foreground">{sub}</p>
      </CardBody>
    </Card>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", strong && "text-[16px] font-semibold")}>{value}</span>
    </div>
  );
}
