import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { affiliatePortal } from "@/server/domain/affiliates";
import { PayTo, ShareLink } from "./parts";

export const metadata: Metadata = { title: "Your affiliate page", referrer: "no-referrer" };

const cad = (c: number) => formatMoney(c, "CAD", { showCents: c % 100 !== 0 });
const STATE = { setup: "Setting up their account", trial: "On a free trial", paying: "Paying", past_due: "Paying", ended: "Left", free: "Not paying", paused: "Not paying" } as const;

/** An affiliate's own page: what to share, what they've earned, what's been paid. */
export default async function AffiliatePortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = await affiliatePortal(token);
  if (!p) notFound();
  const { totals: t, org } = p;
  const day = (d: Date) => formatInTz(d, org.timezone, "MMMM d, yyyy");
  const [main, ...others] = p.links;
  const paying = p.people.filter((x) => x.state === "paying" || x.state === "past_due").length;
  return (
    <main className="mx-auto max-w-2xl space-y-10 pb-10">
      <header>
        <div className="mb-6 flex items-center gap-3">
          {org.logoUrl && <Image src={org.logoUrl} alt="" width={36} height={36} unoptimized className="size-9 rounded-md object-contain" />}
          <p className="text-[14.5px] font-medium">{org.name}</p>
        </div>
        <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{p.name}</h1>
        <p className="mt-1.5 text-[15.5px] text-muted-foreground">You earn {p.deal.charAt(0).toLowerCase() + p.deal.slice(1)}, before tax.</p>
      </header>

      {p.paused && <Alert tone="warning" title="Your link is paused">New people don&apos;t count right now. Clients you already sent still earn for you. Ask {org.name} about it.</Alert>}

      {main && (
        <section aria-labelledby="share">
          <h2 id="share" className="text-[17px] font-semibold">Share this link</h2>
          <ShareLink url={main.url} label="Your link" big />
          {others.length > 0 && (
            <ul className="mt-4 space-y-3">
              {others.map((l) => (
                <li key={l.url}>
                  <p className="text-[13.5px] text-muted-foreground">{l.label}</p>
                  <ShareLink url={l.url} label={l.label} />
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[13.5px] text-muted-foreground">Whoever signs up within {p.cookieDays} {p.cookieDays === 1 ? "day" : "days"} of using it counts as yours. Always say that you earn a commission.</p>
        </section>
      )}

      <section aria-labelledby="money">
        <h2 id="money" className="text-[17px] font-semibold">What you&apos;ve earned</h2>
        <dl className="mt-3 grid grid-cols-3 gap-4 border-y border-border py-4">
          {[
            ["Owed to you", Math.max(0, t.due)],
            ["On hold", t.held],
            ["Paid to you", t.paid],
          ].map(([label, n]) => (
            <div key={label}>
              <dt className="text-[13.5px] text-muted-foreground">{label}</dt>
              <dd className="text-[22px] font-semibold tabular-nums">{cad(n as number)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[13.5px] text-muted-foreground">
          {p.holdDays > 0 && `A commission stays on hold for ${p.holdDays} days, in case the client gets a refund. `}
          {t.due < 0 && `A client was refunded after you were paid, so your next ${cad(-t.due)} goes toward that.`}
        </p>
        {p.payouts.length > 0 && (
          <ul className="mt-4 divide-y divide-border border-t border-border text-[14.5px]">
            {p.payouts.map((o) => (
              <li key={o.id} className="flex justify-between gap-4 py-2.5">
                <span>
                  Paid {formatInTz(`${o.paidOn}T12:00:00Z`, "UTC", "MMMM d, yyyy")}
                  {o.method && <span className="text-muted-foreground"> by {o.method}</span>}
                </span>
                <span className="tabular-nums">{cad(o.cents)}</span>
              </li>
            ))}
          </ul>
        )}
        <PayTo token={token} value={p.payTo} />
      </section>

      <section aria-labelledby="people">
        <h2 id="people" className="text-[17px] font-semibold">Who you&apos;ve sent</h2>
        <p className="mt-1 text-[14.5px] text-muted-foreground">
          {p.visits} {p.visits === 1 ? "visit" : "visits"}, {p.people.length} {p.people.length === 1 ? "person" : "people"} got in touch or signed up, {paying} {paying === 1 ? "is" : "are"} paying.
        </p>
        {p.people.length > 0 && (
          <ul className="mt-3 divide-y divide-border border-y border-border text-[14.5px]">
            {p.people.map((x) => (
              <li key={x.id} className="flex justify-between gap-4 py-2.5">
                <span>
                  {day(x.at)}
                  <span className="block text-[13.5px] text-muted-foreground">{x.state ? STATE[x.state] : "Got in touch"}</span>
                </span>
                <span className="tabular-nums">{cad(x.earned)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[13.5px] text-muted-foreground">Names aren&apos;t shown here, to protect their privacy.</p>
      </section>

      {p.rules && (
        <section aria-labelledby="rules">
          <h2 id="rules" className="text-[17px] font-semibold">The rules</h2>
          <p className="mt-2 whitespace-pre-line text-[14.5px]">{p.rules}</p>
        </section>
      )}

      <footer className="border-t border-border pt-5 text-[13.5px] text-muted-foreground">
        This page is private to you, so don&apos;t share its address. Questions?{" "}
        {org.email ? <a href={`mailto:${org.email}`} className="text-primary hover:underline">Write to {org.name}</a> : org.phone ? `Call ${org.phone}` : `Ask ${org.name}`}.
      </footer>
    </main>
  );
}
