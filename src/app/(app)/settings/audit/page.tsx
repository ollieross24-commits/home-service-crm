import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, History } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { changeHistory, type HistoryEntry, type HistoryFilter } from "@/server/domain/history";
import { ACTIONS, HISTORY_GROUPS, type Line } from "@/lib/change-history";
import { formatInTz, shiftIsoDay, todayIso } from "@/lib/dates";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { HistoryFilters } from "./filters";

export const metadata: Metadata = { title: "Change history" };

const SHOWN = 6;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function Change({ line }: { line: Line }) {
  return (
    <li className="text-pretty break-words">
      {line.label}
      {line.note && <span className="text-foreground"> {line.note}</span>}
      {line.from && (
        <>
          {" "}
          from <span className="text-foreground">{line.from}</span>
        </>
      )}
      {line.to ? (
        <>
          {" "}
          {line.from ? "to" : "set to"} <span className="font-medium text-foreground">{line.to}</span>
        </>
      ) : (
        line.from && " to nothing"
      )}
    </li>
  );
}

function Entry({ e, tz, alone }: { e: HistoryEntry; tz: string; alone: boolean }) {
  const name = e.name && (e.href ? <Link href={e.href} className="font-medium text-primary hover:underline">{e.name}</Link> : <span className="font-medium">{e.name}</span>);
  const several = e.count > 1 || (e.verb === "downloaded" && e.count === 0);
  const what = several ? `${e.count.toLocaleString("en-CA")} ${e.what}` : !e.name && e.href ? <Link href={e.href} className="font-medium text-primary hover:underline">{e.what}</Link> : e.what;
  const more = e.count - e.some.length;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-5 py-3 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
      <time dateTime={e.at.toISOString()} className="order-2 text-[12.5px] tabular text-muted-foreground sm:order-none sm:pt-px">
        {formatInTz(e.at, tz, "h:mm a")}
      </time>
      <div className="order-1 col-span-2 min-w-0 text-[13.5px] sm:order-none sm:col-span-1">
        <p className="text-pretty break-words">
          {e.who ? (
            <>
              <span className="font-medium">{e.who}</span> {e.verb} {what}
              {several && e.name ? ", " : name ? " " : ""}
              {name}
            </>
          ) : (
            <>
              <span className="inline-block first-letter:uppercase">{what}</span>
              {name ? " " : ""}
              {name} {several ? "were" : "was"} {e.verb} automatically
            </>
          )}
        </p>
        {e.some.length > 0 && <p className="mt-0.5 break-words text-[13px] text-muted-foreground">{e.some.join(", ")}{more > 0 ? ` and ${more.toLocaleString("en-CA")} more` : ""}</p>}
        {e.lines.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-[13px] text-muted-foreground">
            {e.lines.slice(0, SHOWN).map((l) => (
              <Change key={l.label} line={l} />
            ))}
          </ul>
        )}
        {e.lines.length > SHOWN && (
          <details className="mt-0.5 text-[13px] text-muted-foreground">
            <summary className="w-fit cursor-pointer font-medium hover:text-foreground">{e.lines.length - SHOWN} more</summary>
            <ul className="mt-0.5 space-y-0.5">
              {e.lines.slice(SHOWN).map((l) => (
                <Change key={l.label} line={l} />
              ))}
            </ul>
          </details>
        )}
      </div>
      {!alone && e.record && (
        <Link href={`/settings/audit?record=${e.record}`} className="relative order-3 self-start whitespace-nowrap text-[12.5px] text-muted-foreground after:absolute after:-inset-2 hover:text-foreground hover:underline sm:order-none" aria-label={`All changes to ${e.what} ${e.name}`.trim()}>
          All changes
        </Link>
      )}
    </li>
  );
}

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePagePermission("audit.view");
  const sp = await searchParams;
  const asked: HistoryFilter = { who: one(sp.who), kind: one(sp.kind), action: one(sp.action), from: one(sp.from), to: one(sp.to), record: one(sp.record), before: one(sp.before) };
  const h = await changeHistory(actor, asked);
  const tz = actor.timezone;
  const today = todayIso(tz);
  const title = (day: string) => (day === today ? "Today" : day === shiftIsoDay(today, -1) ? "Yesterday" : formatInTz(`${day}T12:00:00Z`, "UTC", day.slice(0, 4) === today.slice(0, 4) ? "EEEE, MMMM d" : "EEEE, MMMM d, yyyy"));
  const days = new Map<string, HistoryEntry[]>();
  for (const e of h.entries) {
    const day = formatInTz(e.at, tz, "yyyy-MM-dd");
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  const link = (patch: Partial<HistoryFilter>) => `/settings/audit?${new URLSearchParams(Object.entries({ ...asked, ...patch }).filter((x): x is [string, string] => !!x[1]))}`;
  const alone = !!asked.record;
  const filtered = alone || !!(h.filter.kind || h.filter.action || h.filter.from || h.filter.to || h.filter.who !== "people");
  return (
    <Card>
      {alone ? (
        <CardHeader
          title={h.about ? `All changes to ${h.about.what} ${h.about.name}`.trim() : "All changes"}
          description="From the newest to the oldest, also what happened by itself."
          actions={
            <Link href="/settings/audit" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              <ArrowLeft /> Whole history
            </Link>
          }
        />
      ) : (
        <CardHeader title="Change history" description="Who added, changed, deleted or downloaded what. Nobody can edit or clear this list." />
      )}
      {!alone && (
        <HistoryFilters
          value={{ who: h.filter.who, kind: h.filter.kind ?? "", action: h.filter.action ?? "", from: h.filter.from ?? "", to: h.filter.to ?? "" }}
          team={h.team.map((p) => ({ value: p.id, label: p.name }))}
          kinds={h.kinds.map((k) => ({ value: k, label: HISTORY_GROUPS[k] }))}
          actions={Object.entries(ACTIONS).map(([value, label]) => ({ value, label }))}
          today={today}
        />
      )}
      {h.entries.length === 0 ? (
        <EmptyState
          icon={<History />}
          title={asked.before ? "Nothing older" : filtered ? "Nothing matches" : "Nothing recorded yet"}
          description={asked.before ? undefined : alone ? "It may be from before the history started, or something you can't see." : filtered ? "Try another person, another kind or more days." : "Changes your team makes show up here."}
          action={filtered && !asked.before && !alone ? <Link href="/settings/audit" className={buttonVariants({ variant: "secondary", size: "sm" })}>Clear the filters</Link> : undefined}
        />
      ) : (
        [...days].map(([day, entries]) => (
          <section key={day} className="border-b border-border last:border-b-0" aria-labelledby={`day-${day}`}>
            <h3 id={`day-${day}`} className="border-b border-border bg-surface-2/50 px-5 py-2 text-[13px] font-medium">
              {title(day)}
            </h3>
            <ol className="divide-y divide-border">
              {entries.map((e) => (
                <Entry key={e.key} e={e} tz={tz} alone={alone} />
              ))}
            </ol>
          </section>
        ))
      )}
      {(h.next || asked.before) && (
        <div className="flex flex-wrap gap-2 px-5 py-3">
          {h.next && (
            <Link href={link({ before: h.next })} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Show older
            </Link>
          )}
          {asked.before && (
            <Link href={link({ before: undefined })} className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Back to the newest
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
