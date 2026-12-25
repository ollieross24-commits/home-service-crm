import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { Bars } from "@/components/charts/columns";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { appUrl } from "@/lib/app-url";
import { formatMoney } from "@/lib/money";
import { REPORT_DAYS, readDays } from "@/lib/outbound-reports";
import { pageAt } from "@/lib/own-address";
import { phoneNote, share } from "@/lib/page-numbers";
import { ownAddress } from "@/server/own-address";
import { DomainError } from "@/server/domain/_core/errors";
import { pageNumbers } from "@/server/domain/outbound";
import { requireOutboundPage } from "../../../gate";
import { SourceLink } from "./source-link";
import { Traffic } from "./traffic";

export const metadata: Metadata = { title: "Page numbers" };

type Line = { key: string; name: string; href?: string; note?: string; visits: number; filled: number | null };

export default async function PageNumbersPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ days?: string }> }) {
  const [{ id }, sp, actor] = await Promise.all([params, searchParams, requireOutboundPage("leads.view")]);
  const days = readDays(sp.days);
  if (!z.uuid().safeParse(id).success) notFound();
  const [r, own] = await Promise.all([
    pageNumbers(actor, id, days).catch((e) => {
      if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
      throw e;
    }),
    ownAddress(actor.organizationId),
  ]);
  const { page, now, steps } = r;
  const note = (n: number, of: number) => (share(n, of) ? `${share(n, of)} of the step before` : undefined);
  const phone = phoneNote(r.phone, r.computer);
  return (
    <>
      <Link href={`/outbound/pages/${page.id}`} className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Back to the {page.kind}
      </Link>
      <PageHeader
        title={page.name}
        description={page.live ? undefined : `This ${page.kind} isn't live, so nobody can open it now.`}
        actions={
          <Suspense>
            <UrlSelect param="days" label="Days" options={REPORT_DAYS.map((d) => ({ value: d === 30 ? "" : String(d), label: d === 365 ? "Last 12 months" : `Last ${d} days` }))} />
          </Suspense>
        }
      />
      <Traffic now={now} before={r.before} buckets={r.buckets} days={days} hasForm={page.hasForm} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          {page.hasForm && (
            <Card>
              <CardHeader title="How far they got" description="People who filled it in are followed up to today." />
              <CardBody>
                {now.visits || now.filled ? (
                  <Bars
                    rows={[
                      { name: "Visits", value: now.visits },
                      { name: "Started the form", value: steps.started, note: note(steps.started, now.visits) },
                      { name: "Filled it in", value: now.filled, note: note(now.filled, steps.started) },
                      { name: "Had a meeting", value: steps.met, note: note(steps.met, now.filled) },
                      { name: "Became a client", value: steps.won, note: steps.monthly ? `${formatMoney(steps.monthly, actor.currency, { showCents: false })} a month` : note(steps.won, steps.met) },
                    ]}
                  />
                ) : (
                  <p className="text-[13.5px] text-muted-foreground">Nobody has been here in this time.</p>
                )}
              </CardBody>
            </Card>
          )}
          {r.results.length > 0 && (
            <Card>
              <CardHeader title="Which result they got" description="Under the name each result had that day." />
              <CardBody>
                <Bars rows={r.results.map((x) => ({ name: x.name, value: x.n, note: share(x.n, r.results.reduce((n, y) => n + y.n, 0)) ?? undefined }))} />
              </CardBody>
            </Card>
          )}
          {r.phone.visits + r.computer.visits > 0 && (
            <Card>
              <CardHeader title="Phone or computer" description={phone ?? undefined} />
              <Lines
                first="On a"
                form={page.hasForm}
                rows={[
                  { key: "phone", name: "Phone", ...r.phone },
                  { key: "computer", name: "Computer or tablet", ...r.computer },
                ]}
              />
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Where they came from" />
            {r.sources.length ? <Lines first="Source" form={page.hasForm} rows={r.sources.map((s) => ({ key: s.name, ...s }))} /> : <CardBody className="text-[13.5px] text-muted-foreground">Nobody has been here in this time.</CardBody>}
            {page.live && page.kind === "page" && <SourceLink link={`${pageAt(own ?? appUrl(), !!own)}${page.slug}`} />}
          </Card>
          {r.next.length > 0 && (
            <Card>
              <CardHeader title="The pages after it" description="Where people are sent once they fill it in. Visits also count anyone who came another way." />
              <Lines first="Page" form rows={r.next.map((p) => ({ key: p.id, name: p.name, href: `/outbound/pages/${p.id}/numbers`, note: p.live ? undefined : "Not live", visits: p.visits, filled: p.filled }))} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Lines({ first, form, rows }: { first: string; form: boolean; rows: Line[] }) {
  return (
    <Table>
      <THead>
        <TR>
          <TH>{first}</TH>
          <TH className="text-right">Visits</TH>
          {form && <TH className="text-right">Filled in</TH>}
          {form && <TH className="text-right">Rate</TH>}
        </TR>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.key}>
            <TD className="min-w-32 break-words">
              {r.href ? (
                <Link href={r.href} className="font-medium hover:underline">
                  {r.name}
                </Link>
              ) : (
                r.name
              )}
              {r.note && <span className="block text-[12.5px] text-muted-foreground">{r.note}</span>}
            </TD>
            <TD className="text-right tabular-nums">{r.visits ? r.visits.toLocaleString("en-CA") : "–"}</TD>
            {form && <TD className="text-right tabular-nums">{r.filled === null ? "–" : r.filled.toLocaleString("en-CA")}</TD>}
            {form && <TD className="text-right tabular-nums">{(r.filled !== null && share(r.filled, r.visits)) || "–"}</TD>}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
