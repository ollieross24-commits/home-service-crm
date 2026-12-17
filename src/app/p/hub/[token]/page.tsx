import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, ChevronRight, Download, FileText, Gift, Lock, Mail, Phone, Receipt, Repeat, Ticket } from "lucide-react";
import { getCustomerHub } from "@/server/domain/customers/hub";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { inkOn } from "@/lib/referral-cards";
import { CertificateSide } from "@/components/gift-certificates/certificate-art";
import { ReferCard } from "./refer-card";

export const metadata: Metadata = { title: "Your account" };

const QUOTE_LABEL: Record<string, string> = { sent: "Waiting for you", viewed: "Waiting for you", accepted: "Accepted", converted: "Accepted", declined: "Declined", expired: "Expired" };
const PLAN_LABEL: Record<string, string> = { pending_signature: "Needs your signature", active: "Active", renewed: "Renewed" };

export default async function CustomerHubPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await getCustomerHub(token);
  if (!d || !d.org) notFound();
  const tz = d.org.timezone;
  const owing = d.bills.reduce((s, b) => s + Math.max(0, b.totalCents - b.paidCents), 0);
  const waitingQuotes = d.quotes.filter((q) => q.status === "sent" || q.status === "viewed");
  const toSign = d.plans.filter((p) => p.status === "pending_signature");
  // One total only when everything is in the same currency; otherwise each certificate shows its own balance.
  const giftCurrencies = new Set(d.gifts.map((g) => g.currency));
  const giftLeft = d.gifts.reduce((s, g) => s + g.remainingCents, 0);

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-8">
      <header className="flex items-center gap-3">
        {d.org.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.org.logoUrl} alt="" className="size-11 rounded-lg border border-border bg-white object-contain p-1" />
        ) : (
          <span className="grid size-11 place-items-center rounded-lg bg-primary text-[17px] font-semibold text-primary-foreground" aria-hidden>
            {d.org.name.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-[13px] text-muted-foreground">{d.org.name}</p>
          <h1 className="text-[21px] font-semibold tracking-tight">Hi {d.customer.firstName}</h1>
        </div>
      </header>

      {(owing > 0 || waitingQuotes.length > 0 || toSign.length > 0 || (giftLeft > 0 && giftCurrencies.size === 1)) && (
        <section aria-label="Waiting on you" className="grid gap-2 sm:grid-cols-3">
          {owing > 0 && <Stat label="Balance owing" value={formatMoney(owing)} tone="warn" />}
          {waitingQuotes.length > 0 && <Stat label={waitingQuotes.length === 1 ? "Quote to review" : "Quotes to review"} value={String(waitingQuotes.length)} />}
          {toSign.length > 0 && <Stat label="Plan to sign" value={String(toSign.length)} />}
          {giftLeft > 0 && giftCurrencies.size === 1 && <Stat label="Gift certificate balance" value={formatMoney(giftLeft, d.gifts[0].currency)} tone="good" />}
        </section>
      )}

      {d.visits.length > 0 && (
        <Section title="Coming up" icon={<CalendarDays />}>
          {d.visits.map((v) => (
            <Row key={v.number} title={v.title ?? `Visit #${v.number}`} sub={v.startsAt ? formatInTz(v.startsAt, tz, "EEEE, MMMM d 'at' h:mm a") : "Time to be confirmed"} />
          ))}
        </Section>
      )}

      {d.bills.length > 0 && (
        <Section title="Invoices" icon={<Receipt />}>
          {d.bills.map((b) => {
            const bal = b.totalCents - b.paidCents;
            return (
              <Row
                key={b.number}
                href={`/p/invoice/${b.token}`}
                title={`Invoice #${b.number}`}
                sub={b.status === "paid" ? "Paid" : `${formatMoney(bal)} to pay${b.dueDate ? `, due ${b.dueDate}` : ""}`}
                amount={formatMoney(b.totalCents)}
                action={b.status === "paid" ? undefined : "Pay"}
              />
            );
          })}
        </Section>
      )}

      {d.quotes.length > 0 && (
        <Section title="Quotes" icon={<FileText />}>
          {d.quotes.map((q) => (
            <Row key={q.number} href={`/p/estimate/${q.token}`} title={`Quote #${q.number}`} sub={QUOTE_LABEL[q.status] ?? q.status} amount={formatMoney(q.totalCents)} action={q.status === "sent" || q.status === "viewed" ? "Review" : undefined} />
          ))}
        </Section>
      )}

      {d.plans.length > 0 && (
        <Section title="Maintenance plans" icon={<Repeat />}>
          {d.plans.map((p) => (
            <Row key={p.number} href={`/p/plan/${p.token}`} title={p.name ?? `Plan #${p.number}`} sub={PLAN_LABEL[p.status] ?? p.status} action={p.status === "pending_signature" ? "Sign" : undefined} />
          ))}
        </Section>
      )}

      {d.gifts.length > 0 && (
        <Section title={d.gifts.length === 1 ? "Gift certificate" : "Gift certificates"} icon={<Gift />}>
          {d.gifts.map((g) => {
            const usedPct = g.valueCents > 0 ? Math.min(100, Math.round(((g.valueCents - g.remainingCents) / g.valueCents) * 100)) : 0;
            return (
              <li key={g.id} className="space-y-3 px-4 py-3.5">
                <div className="overflow-hidden rounded-xl border border-border">
                  <CertificateSide side="front" c={g.view} />
                </div>
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[14px] font-semibold">{g.code}</p>
                    <p className="text-[12.5px] text-muted-foreground">{g.remainingCents > 0 ? "Tell us this number when you book." : "Fully used."}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[20px] font-semibold leading-tight tabular">{formatMoney(g.remainingCents, g.currency)}</p>
                    <p className="text-[12.5px] text-muted-foreground">left of {formatMoney(g.valueCents, g.currency)}</p>
                  </div>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${usedPct}% used`}>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${100 - usedPct}%` }} />
                </div>
                {g.uses.length > 0 && (
                  <ul className="space-y-1 text-[12.5px] text-muted-foreground">
                    {g.uses.slice(0, 5).map((u, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>
                          {formatInTz(u.at, tz, "MMM d, yyyy")}
                          {u.invoiceNumber ? ` · Invoice #${u.invoiceNumber}` : ""}
                        </span>
                        <span className="tabular">-{formatMoney(u.amountCents, g.currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-2">
                  <Link href={`/g/c/${g.token}`} className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-[13.5px] font-medium hover:bg-surface-2">
                    View and print
                  </Link>
                  <a href={`/g/c/${g.token}/pdf`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-[13.5px] font-medium hover:bg-surface-2">
                    <Download className="size-4" aria-hidden /> PDF
                  </a>
                </div>
              </li>
            );
          })}
        </Section>
      )}

      {d.referralCards && (
        <Section title="Your referral cards" icon={<Ticket />}>
          <li className="space-y-3 px-4 py-3.5">
            <p className="text-[13.5px] text-muted-foreground">
              Give these to friends who haven&apos;t used {d.org.name} yet. Each one takes {formatMoney(d.referralCards.cards[0].amountCents, d.referralCards.cards[0].currency).replace(/\.00$/, "")} off their first visit.{" "}
              {d.referralCards.progress.ownUsed
                ? "You've used yours. Thank you for spreading the word!"
                : d.referralCards.progress.unlocked
                  ? "Enough friends have used theirs and paid, so you can use your own card on your next visit. Just tell us you'd like to."
                  : `When ${d.referralCards.progress.left === 1 ? "one more friend uses their card and pays their bill" : `${d.referralCards.progress.left} more friends use their card and pay their bill`}, you get the same amount off your next visit.`}
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${d.referralCards.progress.used} of ${d.referralCards.progress.needed} used by friends`}>
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (d.referralCards.progress.used / Math.max(1, d.referralCards.progress.needed)) * 100)}%` }} />
            </div>
            <p className="text-[12.5px] text-muted-foreground">
              <Link href={`/rc/${d.referralCards.cards[0].token}/terms`} className="underline underline-offset-2">
                Card terms and privacy
              </Link>
            </p>
            {!d.referralCards.progress.ownUsed && !d.referralCards.progress.unlocked && (
              <p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <Lock className="size-3.5" aria-hidden /> Your own card unlocks after {d.referralCards.progress.needed} {d.referralCards.progress.needed === 1 ? "friend uses" : "friends use"} theirs and pay their bill ({d.referralCards.progress.used} so far{d.referralCards.progress.pending > 0 ? `, ${d.referralCards.progress.pending} waiting on a bill` : ""}).
              </p>
            )}
          </li>
          {d.referralCards.cards.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <div className="grid h-12 w-20 shrink-0 place-items-center rounded-md text-[15px] font-bold" style={{ background: d.referralCards!.color, color: inkOn(d.referralCards!.color), opacity: c.status === "used" ? 0.45 : 1 }}>
                {formatMoney(c.amountCents, c.currency).replace(/\.00$/, "")}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[13.5px] font-semibold">{c.code}</p>
                <p className="text-[12.5px] text-muted-foreground">{c.status === "used" ? (c.usedAs === "owner" ? "You used this one" : c.counted ? "Used by a friend" : "Used by a friend, bill not paid yet") : "Ready to give away"}</p>
              </div>
              {c.status === "active" && (
                <Link href={`/rc/${c.token}`} className="inline-flex h-9 shrink-0 items-center rounded-lg border border-border px-3 text-[13.5px] font-medium hover:bg-surface-2">
                  Share
                </Link>
              )}
            </li>
          ))}
        </Section>
      )}

      {d.referral && <ReferCard url={d.referral.url} reward={d.referral.reward} company={d.org.name} />}

      <section className="rounded-xl border border-border bg-surface p-4">
        <p className="text-[15px] font-semibold">Need something else done?</p>
        <p className="mt-0.5 text-[13.5px] text-muted-foreground">Ask for a quote and {d.org.name} will get back to you.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/q/${d.org.slug}`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary/90">
            Request a quote
          </Link>
          {d.org.phone && (
            <a href={`tel:${d.org.phone}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-[14px] font-medium hover:bg-surface-2">
              <Phone className="size-4" aria-hidden /> Call
            </a>
          )}
          {d.org.email && (
            <a href={`mailto:${d.org.email}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-[14px] font-medium hover:bg-surface-2">
              <Mail className="size-4" aria-hidden /> Email
            </a>
          )}
        </div>
      </section>
      <p className="text-center text-[12px] text-subtle-foreground">This page is private to you. Don&apos;t share the link.</p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" | "good" }) {
  return (
    <div className={cn("rounded-xl border border-border bg-surface p-3.5", tone === "warn" && "border-warning/40 bg-warning-soft", tone === "good" && "border-success/40 bg-success-soft")}>
      <p className="text-[22px] font-semibold leading-tight tabular">{value}</p>
      <p className="text-[12.5px] text-muted-foreground">{label}</p>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <h2 className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-[13.5px] font-semibold [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        {title}
      </h2>
      <ul className="divide-y divide-border">{children}</ul>
    </section>
  );
}

function Row({ title, sub, amount, href, action }: { title: string; sub: string; amount?: string; href?: string; action?: string }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{title}</span>
        <span className="block truncate text-[12.5px] text-muted-foreground">{sub}</span>
      </span>
      {amount && <span className="shrink-0 text-[14px] tabular">{amount}</span>}
      {action ? <span className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-[12.5px] font-medium text-primary-foreground">{action}</span> : href ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
    </>
  );
  return <li>{href ? <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-surface-2/60">{body}</Link> : <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">{body}</div>}</li>;
}
