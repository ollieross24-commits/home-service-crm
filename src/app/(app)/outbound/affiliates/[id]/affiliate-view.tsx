"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronLeft, Mail, MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Alert, PageHeader } from "@/components/ui/misc";
import { AFFILIATE_STATUS, type AffiliateStatus, type AffiliateTerms } from "@/lib/affiliates";
import { CLIENT_STATE, type ClientState } from "@/lib/client-templates";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { CopyField } from "../../../settings/quote-form/copy-field";
import { newPortalLinkAction, removeAffiliateAction, setStatusAction, undoPayoutAction, voidCommissionAction } from "../actions";
import { AffiliateDialog, AmountDialog, CancelDialog, PayDialog, type Person } from "../dialogs";

type Commission = { id: string; kind: string; client: string | null; note: string | null; paidCents: number; cents: number; earnedAt: string; availableAt: string; voided: boolean; voidReason: string | null; paidOut: boolean };
type Props = {
  tz: string;
  agency: string;
  a: Person & { status: AffiliateStatus; pitch: string | null; payToChangedAt: string | null; approvedAt: string | null };
  programTerms: AffiliateTerms;
  dealText: string;
  portalUrl: string;
  links: { label: string; url: string }[];
  totals: { earned: number; due: number; held: number; paid: number };
  visits: number;
  people: { id: string; at: string; ended: boolean; via: string; deal: string; prospect: { id: string; company: string; stage: string } | null; client: { name: string; state: ClientState } | null; earned: number }[];
  commissions: Commission[];
  payouts: { id: string; cents: number; paidOn: string; method: string | null; reference: string | null }[];
};

const cad = (c: number) => formatMoney(c, "CAD", { showCents: c % 100 !== 0 });

export function AffiliateView({ tz, agency, a, programTerms, dealText, portalUrl, links, totals, visits, people, commissions, payouts }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [open, setOpen] = useState<"edit" | "pay" | "amount" | Commission | null>(null);
  const day = (d: string) => formatInTz(d, tz, "MMM d, yyyy");
  const first = a.name.split(" ")[0];
  const mail = `mailto:${a.email}?subject=${encodeURIComponent(`Your ${agency} affiliate page`)}&body=${encodeURIComponent(`Hi ${first},\n\nHere's your own page, with your link, what you've earned and what's been paid. It's private, so please don't share it.\n\n${portalUrl}\n\n`)}`;
  const isIn = a.status === "active" || a.status === "paused";
  const what = (c: Commission) => (c.kind === "manual" ? c.note : c.kind === "refund" ? `${c.client ?? "A client"} was refunded after you paid this out` : `${c.client ?? "A client"} paid ${cad(c.paidCents)} before tax${c.note ? `. ${c.note}` : ""}`);
  const when = (c: Commission) => (c.voided ? `Cancelled${c.voidReason ? `: ${c.voidReason}` : ""}` : c.paidOut ? "Paid out" : new Date(c.availableAt) > new Date() ? `On hold until ${formatInTz(c.availableAt, tz, "MMM d")}` : "Owed now");

  return (
    <div className="space-y-5">
      <Link href="/outbound/affiliates" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Affiliates
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {a.name} <Badge tone={AFFILIATE_STATUS[a.status].tone}>{AFFILIATE_STATUS[a.status].label}</Badge>
          </span>
        }
        description={[a.company, a.email, a.phone].filter(Boolean).join(", ")}
        actions={
          <>
            {isIn && totals.due > 0 && <Button onClick={() => setOpen("pay")}>Pay {cad(totals.due)}</Button>}
            {!isIn && <Button loading={pending} onClick={() => run(() => setStatusAction(a.id, "active"))}>Let them in</Button>}
            {a.status === "pending" && <Button variant="secondary" disabled={pending} onClick={() => run(() => setStatusAction(a.id, "declined"))}>Turn down</Button>}
            <Button variant="secondary" onClick={() => setOpen("edit")}>Edit</Button>
            <Dropdown>
              <DropdownTrigger asChild>
                <Button size="icon" variant="secondary" aria-label="More">
                  <MoreHorizontal />
                </Button>
              </DropdownTrigger>
              <DropdownContent>
                {isIn && <DropdownItem onSelect={() => setOpen("amount")}>Add an amount</DropdownItem>}
                {isIn && <DropdownItem onSelect={() => run(() => newPortalLinkAction(a.id))}>Replace their private link</DropdownItem>}
                {a.status === "active" && <DropdownItem onSelect={() => run(() => setStatusAction(a.id, "paused"))}>Pause their link</DropdownItem>}
                {a.status === "paused" && <DropdownItem onSelect={() => run(() => setStatusAction(a.id, "active"))}>Turn their link back on</DropdownItem>}
                {commissions.length === 0 && payouts.length === 0 && (
                  <>
                    {isIn && <DropdownSeparator />}
                    <DropdownItem onSelect={() => run(() => removeAffiliateAction(a.id), () => router.push("/outbound/affiliates"))}>Remove</DropdownItem>
                  </>
                )}
              </DropdownContent>
            </Dropdown>
          </>
        }
      />
      {a.status === "paused" && <Alert title="Their link doesn't count while they're paused">Clients they already sent keep earning for them.</Alert>}
      {a.status === "pending" && a.pitch && (
        <Card>
          <CardHeader title="What they wrote" />
          <CardBody>
            <p className="max-w-prose whitespace-pre-line break-words text-[14px]">{a.pitch}</p>
          </CardBody>
        </Card>
      )}

      {isIn && (
        <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
          <div className="space-y-5">
            <Card>
              <CardHeader title="Commission" description={`${dealText}.`} />
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-border px-5 py-4 sm:grid-cols-4">
                {[
                  ["Owed now", totals.due],
                  ["On hold", totals.held],
                  ["Paid out", totals.paid],
                  ["Earned in all", totals.earned],
                ].map(([label, n]) => (
                  <div key={label}>
                    <dt className="text-[13px] text-muted-foreground">{label}</dt>
                    <dd className="text-[18px] font-semibold tabular-nums">{cad(n as number)}</dd>
                  </div>
                ))}
              </dl>
              {totals.due < 0 && <p className="border-b border-border px-5 py-3 text-[13.5px] text-muted-foreground">They were paid {cad(-totals.due)} too much, because a client was refunded or you took money off. It comes off what they earn next.</p>}
              {commissions.length === 0 ? (
                <p className="px-5 py-6 text-[14px] text-muted-foreground">Nothing yet. A commission shows up here when a client they sent makes a payment.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {commissions.map((c) => (
                    <li key={c.id} className="grid grid-cols-[1fr_auto_2rem] items-center gap-x-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className={cn("break-words text-[14px]", c.voided && "text-muted-foreground line-through")}>{what(c)}</p>
                        <p className="text-[13px] text-muted-foreground">
                          {day(c.earnedAt)}. {when(c)}
                        </p>
                      </div>
                      <p className={cn("text-[14.5px] tabular-nums", c.voided && "text-muted-foreground line-through")}>{cad(c.cents)}</p>
                      {!c.paidOut && (
                        <Dropdown>
                          <DropdownTrigger asChild>
                            <Button size="icon-sm" variant="ghost" aria-label={`More for ${what(c)}`} disabled={pending}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownTrigger>
                          <DropdownContent>{c.voided ? <DropdownItem onSelect={() => run(() => voidCommissionAction(c.id, null))}>Bring it back</DropdownItem> : <DropdownItem onSelect={() => setOpen(c)}>Cancel it</DropdownItem>}</DropdownContent>
                        </Dropdown>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader title="People they sent" description={`${visits} ${visits === 1 ? "visit" : "visits"} to their links.`} />
              {people.length === 0 ? (
                <p className="px-5 py-6 text-[14px] text-muted-foreground">Nobody yet. New people who fill in a form, book a meeting or sign up after using the link show up here.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {people.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-[14.5px]">
                          {p.prospect ? <Link href={`/outbound/prospects/${p.prospect.id}`} className="truncate font-medium hover:underline">{p.client?.name ?? p.prospect.company}</Link> : <span className="truncate font-medium">{p.client?.name ?? "Someone since removed"}</span>}
                          {p.client ? <Badge tone={CLIENT_STATE[p.client.state].tone}>{CLIENT_STATE[p.client.state].label}</Badge> : <Badge>Prospect</Badge>}
                        </p>
                        <p className="text-[13px] text-muted-foreground">
                          {p.ended ? "Credit moved or taken off" : `${p.via === "manual" ? "You added this" : "Came"} ${day(p.at)}`}. {p.deal}.
                        </p>
                      </div>
                      <p className="text-[14.5px] tabular-nums">{cad(p.earned)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="space-y-5">
            <Card>
              <CardHeader title="Their own page" description="Their link, their numbers and their payouts, without signing in. Anyone with this address can see it, so send it only to them." />
              <CardBody className="space-y-3">
                <CopyField label="Private page" value={portalUrl} openable />
                <a href={mail} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <Mail /> Write them an email
                </a>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Links they share" />
              <CardBody className="space-y-3">{links.length ? links.map((l) => <CopyField key={l.url} label={l.label} value={l.url} />) : <p className="text-[14px] text-muted-foreground">None of your chosen pages are live.</p>}</CardBody>
            </Card>
            <Card>
              <CardHeader title="How they get paid" />
              <CardBody className="space-y-3 text-[14px]">
                <p className="break-words">{a.payTo ?? <span className="text-muted-foreground">They haven&apos;t said yet. They can fill it in on their page.</span>}</p>
                {a.payToChangedAt && <p className="text-[13px] text-muted-foreground">They changed it on {day(a.payToChangedAt)}.</p>}
                {payouts.length > 0 && (
                  <ul className="divide-y divide-border border-t border-border">
                    {payouts.map((o) => (
                      <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0">
                          <span className="block tabular-nums">{cad(o.cents)}</span>
                          <span className="block truncate text-[13px] text-muted-foreground">
                            {formatInTz(`${o.paidOn}T12:00:00Z`, "UTC", "MMM d, yyyy")}
                            {[o.method, o.reference].filter(Boolean).map((x) => `, ${x}`)}
                          </span>
                        </span>
                        <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => undoPayoutAction(o.id))} aria-label={`Undo the ${cad(o.cents)} payout`}>
                          Undo
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
            {a.note && (
              <Card>
                <CardHeader title="Your note" />
                <CardBody>
                  <p className="whitespace-pre-line break-words text-[14px]">{a.note}</p>
                </CardBody>
              </Card>
            )}
          </div>
        </div>
      )}

      {open === "edit" && <AffiliateDialog person={a} programTerms={programTerms} onClose={() => setOpen(null)} />}
      {open === "pay" && <PayDialog who={{ id: a.id, name: a.name, due: totals.due, payTo: a.payTo, payToChangedAt: a.payToChangedAt }} tz={tz} onClose={() => setOpen(null)} />}
      {open === "amount" && <AmountDialog id={a.id} name={first} onClose={() => setOpen(null)} />}
      {open && typeof open === "object" && <CancelDialog id={open.id} what={`this ${cad(open.cents)} commission`} onClose={() => setOpen(null)} />}
    </div>
  );
}
