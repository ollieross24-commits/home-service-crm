"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { TimeAgo } from "@/components/ui/time-ago";
import { AFFILIATE_STATUS, DEFAULT_TERMS, type AffiliateStatus, type AffiliateTarget, type AffiliateTerms } from "@/lib/affiliates";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { setStatusAction, undoPayoutAction } from "./actions";
import { AffiliateDialog, PayDialog, type Owed } from "./dialogs";
import { ProgramForm, type Choice } from "./program-form";

type Row = { id: string; name: string; company: string | null; email: string; status: AffiliateStatus; pitch: string | null; payTo: string | null; payToChangedAt: string | null; createdAt: string; visits: number; people: number; clients: number; paying: number; earned: number; due: number; held: number; paid: number };
type Payout = { id: string; affiliateId: string; name: string; cents: number; paidOn: string; method: string | null; reference: string | null };
type Props = {
  tab: "people" | "payouts" | "program";
  tz: string;
  program: { terms: AffiliateTerms; holdDays: number; cookieDays: number; targets: AffiliateTarget[]; open: boolean; intro: string | null; rules: string | null; joinUrl: string; dealText: string; brokenLinks: boolean } | null;
  choices: Choice[];
  people: Row[];
  totals: { due: number; held: number; paid: number };
  payouts: Payout[];
  stripeError: boolean;
};

const cad = (c: number) => formatMoney(c, "CAD", { showCents: c % 100 !== 0 });

export function AffiliatesView({ tab, tz, program, choices, people, totals, payouts, stripeError }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<Owed | null>(null);
  const asking = people.filter((p) => p.status === "pending");
  const inside = people.filter((p) => p.status === "active" || p.status === "paused");
  const owed = inside.filter((p) => p.due > 0).length;

  if (!program)
    return (
      <div className="max-w-3xl space-y-5">
        <PageHeader title="Affiliates" description="People who send you clients for a commission. They share a link, Squall keeps track of who came from it and works out what you owe." />
        <ProgramForm program={null} choices={choices} />
      </div>
    );

  const tabs = [
    { key: "people", label: "People", n: inside.length },
    { key: "payouts", label: "Payouts", n: payouts.length },
    { key: "program", label: "Program", n: null },
  ] as const;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Affiliates"
        description={`They earn ${program.dealText.charAt(0).toLowerCase()}${program.dealText.slice(1)}.`}
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add an affiliate
          </Button>
        }
      />
      {program.brokenLinks && (
        <Alert tone="danger" title="Affiliate links lead nowhere right now">
          The pages they open were switched off. <Link href="/outbound/affiliates?tab=program" className="text-primary underline">Choose where links lead</Link>.
        </Alert>
      )}
      {stripeError && <Alert tone="warning" title="Couldn't check Stripe just now">New payments may be missing here. Squall tries again within the day.</Alert>}

      <nav aria-label="Affiliates" className="flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <Link key={t.key} href={t.key === "people" ? "/outbound/affiliates" : `/outbound/affiliates?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-[13.5px]", tab === t.key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label} {t.n !== null && <span className="tabular-nums text-muted-foreground">{t.n}</span>}
          </Link>
        ))}
      </nav>

      {tab === "people" && (
        <>
          {inside.length > 0 && (
            <p className="text-[14.5px]">
              {totals.due > 0 ? (
                <>
                  You owe <strong className="font-semibold tabular-nums">{cad(totals.due)}</strong> to {owed} {owed === 1 ? "person" : "people"}.
                </>
              ) : (
                "You don't owe anyone right now."
              )}
              {totals.held > 0 && <span className="text-muted-foreground"> Another {cad(totals.held)} is on hold in case of refunds.</span>}
            </p>
          )}

          {asking.length > 0 && (
            <Card>
              <CardHeader title={asking.length === 1 ? "Someone wants to join" : `${asking.length} people want to join`} />
              <ul className="divide-y divide-border">
                {asking.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
                    <div className="min-w-0 flex-1 basis-72 space-y-1">
                      <p className="text-[14.5px] font-medium">{p.name}{p.company && <span className="font-normal text-muted-foreground">, {p.company}</span>}</p>
                      <p className="break-words text-[13px] text-muted-foreground">{p.email}, <TimeAgo date={p.createdAt} /></p>
                      {p.pitch && <p className="max-w-prose whitespace-pre-line break-words text-[14px]">{p.pitch}</p>}
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={pending} onClick={() => run(() => setStatusAction(p.id, "active"), () => router.push(`/outbound/affiliates/${p.id}`))}>
                        Let them in
                      </Button>
                      <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => setStatusAction(p.id, "declined"))}>
                        Turn down
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {inside.length === 0 ? asking.length === 0 && (
            <EmptyState title="Nobody yet" description={program.open ? "Share the page where people ask to join, or add someone you know." : "Add someone you know, like a happy client or a bookkeeper who works with trades."} action={<Button onClick={() => setAdding(true)}><Plus /> Add an affiliate</Button>} />
          ) : (
            <Card>
              <Table>
                <THead>
                  <TR>
                    <TH>Name</TH>
                    <TH className="text-right max-sm:hidden">Visits</TH>
                    <TH className="text-right max-sm:hidden">People sent</TH>
                    <TH className="text-right max-sm:hidden">Paying</TH>
                    <TH className="text-right max-sm:hidden">Earned</TH>
                    <TH className="text-right">Owed now</TH>
                    <TH />
                  </TR>
                </THead>
                <TBody>
                  {inside.map((p) => (
                    <TR key={p.id}>
                      <TD className="sm:min-w-44">
                        <Link href={`/outbound/affiliates/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>{" "}
                        {p.status === "paused" && <Badge tone="neutral">{AFFILIATE_STATUS.paused.label}</Badge>}
                        <p className="max-w-40 truncate text-[12.5px] sm:max-w-60 text-muted-foreground">{p.company ?? p.email}</p>
                      </TD>
                      <TD className="text-right tabular-nums max-sm:hidden">{p.visits}</TD>
                      <TD className="text-right tabular-nums max-sm:hidden">{p.people}</TD>
                      <TD className="text-right tabular-nums max-sm:hidden">{p.paying}</TD>
                      <TD className="text-right tabular-nums max-sm:hidden">{cad(p.earned)}</TD>
                      <TD className={cn("text-right tabular-nums", p.due > 0 && "font-medium", p.due === 0 && "text-muted-foreground")}>{cad(p.due)}</TD>
                      <TD className="w-20 text-right">
                        {p.due > 0 && (
                          <Button size="sm" variant="secondary" onClick={() => setPaying(p)} aria-label={`Pay ${p.name}`}>
                            Pay
                          </Button>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </Card>
          )}
        </>
      )}

      {tab === "payouts" &&
        (payouts.length === 0 ? (
          <EmptyState title="No payouts yet" description="When you've paid someone, press Pay next to their name to record it." />
        ) : (
          <Card>
            <CardHeader
              title={`${cad(totals.paid)} paid so far`}
              actions={
                // A file, not a page: a plain link keeps the browser's own download.
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                <a href="/api/export/affiliate-payouts" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <Download /> Download for your books
                </a>
              }
            />
            <ul className="divide-y divide-border">
              {payouts.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-[14.5px]">
                      <Link href={`/outbound/affiliates/${o.affiliateId}`} className="font-medium hover:underline">{o.name}</Link> <span className="tabular-nums">{cad(o.cents)}</span>
                    </p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {formatInTz(`${o.paidOn}T12:00:00Z`, "UTC", "MMM d, yyyy")}
                      {[o.method, o.reference].filter(Boolean).map((x) => `, ${x}`)}
                    </p>
                  </div>
                  <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => undoPayoutAction(o.id))} aria-label={`Undo the payout to ${o.name}`}>
                    Undo
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {tab === "program" && (
        <div className="max-w-3xl">
          <ProgramForm program={program} choices={choices} />
        </div>
      )}

      {adding && <AffiliateDialog person={null} programTerms={program.terms ?? DEFAULT_TERMS} onClose={() => setAdding(false)} onDone={(id) => router.push(`/outbound/affiliates/${id}`)} />}
      {paying && <PayDialog who={paying} tz={tz} onClose={() => setPaying(null)} />}
    </div>
  );
}
