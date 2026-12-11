import type { Metadata } from "next";
import Link from "next/link";
import { CalendarHeart } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { isNeverBack, listDueForService, listHiddenFromDue } from "@/server/domain/rebook";
import { gapSuggestions } from "@/server/domain/rebook/gaps";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { toE164 } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { DUE_BUCKETS, dueLabel, everyLabel, rebookMessage } from "@/lib/rebook";
import { DefaultCadence, DueRow, HiddenList, OnTheWay, type DueRowData } from "./due-list";
import { gapRow } from "./gap-rows";

export const metadata: Metadata = { title: "Due for service" };

export default async function DueForServicePage() {
  const actor = await requirePagePermission("jobs.view");
  const due = listDueForService(actor);
  const [data, hidden, gaps] = await Promise.all([due, listHiddenFromDue(actor), gapSuggestions(actor, { due })]);
  const tz = actor.timezone;
  const canEdit = can(actor, "customers.edit");
  const canBook = can(actor, "jobs.create");

  const row = (c: (typeof data.groups.due)[number]): DueRowData => {
    return {
      id: c.id,
      name: c.name,
      address: c.address,
      lastJobId: c.lastJobId,
      last: `${c.lastTitle ?? "Last visit"} · ${fmtTz(c.lastAt, tz, "MMM d, yyyy")}`,
      every: `${c.learned ? "Usually" : "Default"} ${everyLabel(c.everyDays)}${c.visits > 1 ? ` · ${c.visits} visits` : ""}`,
      due: dueLabel(c.daysPastDue),
      bucket: c.bucket,
      avg: c.avgCents > 0 ? formatMoney(c.avgCents, actor.currency, { showCents: false }) : null,
      phone: c.phone ? toE164(c.phone) : null,
      email: c.email,
      smsOk: c.smsOptIn,
      emailOk: c.emailOptIn,
      message: rebookMessage({ firstName: c.firstName ?? c.name.split(" ")[0] ?? null, business: data.business, lastService: c.lastTitle, monthsSince: c.monthsSince }),
    };
  };

  const total = data.groups.due.length + data.groups.overdue.length + data.groups.soon.length;
  const sum = (k: keyof typeof data.groups) => data.groups[k].reduce((s, c) => s + c.avgCents, 0);

  return (
    <>
      <PageHeader
        title="Due for service"
        description="Customers whose usual time to book has come round, with nothing booked and no plan. Text and Email open your own phone or email; nothing is sent for you."
        actions={can(actor, "settings.manage") ? <DefaultCadence days={data.defaultDays} saved={data.savedDays} /> : null}
      />

      {total === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarHeart />}
            title="Nobody's due right now"
            description="When a customer's usual time to book comes round, they'll show up here with what they usually spend and a one-tap way to book them again."
            action={
              <Link href="/customers" className="text-[13.5px] font-medium text-primary hover:underline">
                See all customers
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-5">
          <nav aria-label="Groups" className="grid grid-cols-3 gap-2 sm:gap-3">
            {DUE_BUCKETS.map((b) => (
              <a
                key={b.key}
                href={`#${b.key}`}
                className="rounded-[var(--radius-lg)] border border-border bg-surface px-3 py-2.5 shadow-[var(--shadow-sm)] transition-colors hover:border-border-strong sm:px-4 sm:py-3"
              >
                <span className="block text-[12px] font-medium text-muted-foreground">{b.title}</span>
                <span className="mt-0.5 block text-[20px] font-semibold tabular sm:text-[22px]">{data.groups[b.key].length}</span>
                <span className="block truncate text-[12px] text-subtle-foreground tabular">{sum(b.key) > 0 ? `~${formatMoney(sum(b.key), actor.currency, { showCents: false })}` : "\u00a0"}</span>
              </a>
            ))}
          </nav>

          {gaps.length > 0 && (
            <OnTheWay rows={gaps.map((g) => gapRow(g, { tz, business: data.business, withDay: true, withPerson: true }))} canBook={canBook} />
          )}

          {DUE_BUCKETS.map((b) =>
            data.groups[b.key].length === 0 ? null : (
              <section key={b.key} id={b.key} aria-labelledby={`${b.key}-title`} className="scroll-mt-20">
                <div className="mb-2 px-1">
                  <h2 id={`${b.key}-title`} className="text-[15px] font-semibold tracking-tight">
                    {b.title} <span className="font-normal text-muted-foreground tabular">· {data.groups[b.key].length}</span>
                  </h2>
                  <p className="text-[13px] text-muted-foreground">{b.description}</p>
                </div>
                <Card>
                  <ul className="divide-y divide-border">
                    {data.groups[b.key].slice(0, 200).map((c) => (
                      <DueRow key={c.id} c={row(c)} canEdit={canEdit} canBook={canBook} />
                    ))}
                  </ul>
                </Card>
              </section>
            ),
          )}
        </div>
      )}

      {hidden.length > 0 && (
        <HiddenList
          canEdit={canEdit}
          rows={hidden.map((h) => ({ id: h.id, name: h.name, back: isNeverBack(h.until) ? "Not coming back" : `Back ${fmtTz(h.until!, tz, "MMM d")}` }))}
        />
      )}
    </>
  );
}
