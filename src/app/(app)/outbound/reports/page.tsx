import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listOwners, myReportMail, outboundReport } from "@/server/domain/outbound";
import { Bars } from "@/components/charts/columns";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { OUTCOMES, OUTCOME_INFO, type Outcome } from "@/lib/outbound";
import { REPORT_DAYS, readDays } from "@/lib/outbound-reports";
import { can } from "@/server/domain/_core/actor";
import { requireOutboundPage } from "../gate";
import { emailStatus } from "@/server/integrations/email";
import { MailCard } from "./mail-card";
import { Overview } from "./overview";

export const metadata: Metadata = { title: "Outbound reports" };

const STEPS = ["Added", "Called or messaged", "Talked or wrote back", "Meeting", "Proposal", "Won"];
const KIND: Record<string, string> = { manual: "Written by hand", bulk: "Sent to many", workflow: "From workflows", booking: "Meeting reminders", proposal: "Proposals" };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

export default async function OutboundReportsPage({ searchParams }: { searchParams: Promise<{ days?: string; who?: string }> }) {
  const [sp, actor] = await Promise.all([searchParams, requireOutboundPage("leads.view")]);
  const days = readDays(sp.days);
  const all = can(actor, "reports.view");
  const owners = all ? await listOwners(actor) : [];
  const who = owners.find((o) => o.id === sp.who) ?? null;
  const [r, every, mail] = await Promise.all([outboundReport(actor, days, who?.id ?? null), myReportMail(actor), emailStatus(actor.organizationId, "notification.outbound_report")]);
  const money = (c: number) => formatMoney(c, actor.currency, { showCents: false });
  const kept = r.meetings.showed + r.meetings.missed;
  const outcomes = OUTCOMES.map((o: Outcome) => ({ name: OUTCOME_INFO[o].label, value: r.outcomes.find((x) => x.outcome === o)?.n ?? 0 })).filter((o) => o.value).sort((a, b) => b.value - a.value);
  const answers = r.messages.some((m) => m.answered);
  const back = r.messages.reduce((s, m) => s + m.problems, 0);
  const sent = r.messages.reduce((s, m) => s + m.sent, 0);
  return (
    <>
      <PageHeader
        title="Outbound reports"
        description={all ? undefined : "These are your own numbers."}
        actions={
          <Suspense>
            <UrlSelect param="days" label="Days" options={REPORT_DAYS.map((d) => ({ value: d === 30 ? "" : String(d), label: d === 365 ? "Last 12 months" : `Last ${d} days` }))} />
            {owners.length > 1 && <UrlSelect param="who" label="Person" options={[{ value: "", label: "Everyone" }, ...owners.map((o) => ({ value: o.id, label: o.name }))]} />}
          </Suspense>
        }
      />
      <Overview now={r.now} before={r.before} buckets={r.buckets} days={days} currency={actor.currency} daysToWin={r.daysToWin} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="How far new prospects got" description={`Everyone added in the last ${days} days, and where they are today.`} />
          <CardBody>
            {r.steps[0] ? <Bars rows={STEPS.map((name, i) => ({ name, value: r.steps[i], note: i ? `${pct(r.steps[i], r.steps[i - 1])} of the step before` : undefined }))} /> : <None>Nobody was added.</None>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="How calls went" />
          <CardBody>{outcomes.length ? <Bars rows={outcomes} /> : <None>No calls were logged.</None>}</CardBody>
        </Card>
      </div>

      <div className="mt-4 space-y-4">
        <Card>
          <CardHeader title="Where they came from" description="Prospects added in this time, and what they turned into since." />
          {r.sources.length ? (
            <Numbers head={["Source", "Prospects", "Meetings", "Won", "Monthly value"]} rows={r.sources.slice(0, 15).map((s) => ({ key: s.name, cells: [s.name, s.prospects, s.meetings, s.won, s.monthly ? money(s.monthly) : "–"] }))} />
          ) : (
            <CardBody>
              <None>Nobody was added.</None>
            </CardBody>
          )}
          <CardBody className="border-t border-border text-[13px]">
            <Link href="/outbound/ads" className="font-medium text-primary hover:underline">
              See what came of your Google and Facebook ads
            </Link>
          </CardBody>
        </Card>
        {r.ads.length > 0 && (
          <Card>
            <CardHeader title="Ads and campaigns" description="From the utm tags on links to your landing pages." />
            <Numbers head={["Campaign", "People", "Meetings", "Won", "Monthly value"]} rows={r.ads.map((a) => ({ key: `${a.source}|${a.campaign}`, cells: [[a.campaign || "No campaign name", a.source].filter(Boolean).join(", "), a.people, a.meetings, a.won, Number(a.monthly) ? money(Number(a.monthly)) : "–"] }))} />
          </Card>
        )}
        {all && r.team.length > 0 && (
          <Card>
            <CardHeader title="Your team" />
            <Numbers head={["Person", "Calls", "Reached", "Meetings", "Won", "Monthly value"]} rows={r.team.map((t) => ({ key: t.id, cells: [t.name, t.calls, pct(t.reached, t.calls), t.meetings, t.won, t.monthly ? money(t.monthly) : "–"] }))} />
          </Card>
        )}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Messages" description={sent ? `${sent.toLocaleString("en-CA")} sent, ${r.replies.toLocaleString("en-CA")} ${r.replies === 1 ? "reply" : "replies"} back.` : undefined} />
          {sent ? (
            <>
              <Numbers head={["Kind", "Sent", ...(back ? ["Came back"] : []), "Opened", "Tapped a link", ...(answers ? ["Answered"] : [])]} rows={r.messages.map((m) => ({ key: `${m.source}${m.channel}`, cells: [`${KIND[m.source] ?? "Other"}, ${m.channel === "email" ? "email" : "text"}`, m.sent, ...(back ? [m.channel === "email" ? pct(m.problems, m.sent) : "–"] : []), m.channel === "email" ? pct(m.opened, m.sent) : "–", pct(m.tapped, m.sent), ...(answers ? [m.channel === "email" ? pct(m.answered, m.sent) : "–"] : [])] }))} />
              <CardBody className="border-t border-border text-[12.5px] text-muted-foreground">Opens are a rough guide. Some mail apps open every email by themselves.{back > 0 && " Came back counts emails that bounced or were marked as spam."}</CardBody>
            </>
          ) : (
            <CardBody>
              <None>Nothing was sent.</None>
            </CardBody>
          )}
        </Card>
        <Card>
          <CardHeader title="Meetings that were due" description={kept ? `${pct(r.meetings.showed, kept)} showed up.` : undefined} />
          <CardBody>
            {kept + r.meetings.canceled + r.meetings.ahead ? (
              <Bars rows={[{ name: "Showed up", value: r.meetings.showed }, { name: "Didn't show", value: r.meetings.missed }, { name: "Canceled", value: r.meetings.canceled }, { name: "Not marked yet", value: r.meetings.ahead }].filter((x) => x.value)} />
            ) : (
              <None>No meetings were due.</None>
            )}
          </CardBody>
        </Card>
        {r.lost.length > 0 && (
          <Card>
            <CardHeader title="Why deals were lost" />
            <CardBody>
              <Bars rows={r.lost.map((l) => ({ name: l.reason, value: l.n }))} />
            </CardBody>
          </Card>
        )}
        {r.pages.length > 0 && (
          <Card>
            <CardHeader title="Pages and forms" />
            <Numbers head={["Page", "Visits", "Filled in", "Rate"]} rows={r.pages.map((p) => ({ key: p.id, href: `/outbound/pages/${p.id}/numbers`, cells: [p.name, p.views, p.answers, p.views ? pct(Math.min(p.answers, p.views), p.views) : "–"] }))} />
          </Card>
        )}
        <MailCard every={every} email={actor.userEmail ?? "you"} connected={mail.connected} />
      </div>
    </>
  );
}

const None = ({ children }: { children: React.ReactNode }) => <p className="text-[13.5px] text-muted-foreground">{children}</p>;

function Numbers({ head, rows }: { head: string[]; rows: { key: string; href?: string; cells: (string | number)[] }[] }) {
  return (
    <Table>
      <THead>
        <TR>
          {head.map((h, i) => (
            <TH key={h} className={i ? "text-right" : undefined}>
              {h}
            </TH>
          ))}
        </TR>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.key}>
            {r.cells.map((c, i) => (
              <TD key={i} className={i ? "text-right tabular-nums" : "min-w-40 font-medium"}>
                {!i && r.href ? (
                  <Link href={r.href} className="hover:underline">
                    {c}
                  </Link>
                ) : typeof c === "number" ? (
                  c.toLocaleString("en-CA")
                ) : (
                  c
                )}
              </TD>
            ))}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
