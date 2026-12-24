import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import { PrintDocButton } from "@/components/crm/print-doc-button";
import { HEADLINE } from "@/components/landing/fonts";
import { publicReport } from "@/server/domain/outbound/site-checks";
import { formatInTz } from "@/lib/dates";
import { DEFAULT_STYLE, pageTokens } from "@/lib/landing-pages";
import { formatPhone } from "@/lib/phone";
import { lines, tally } from "@/lib/site-check";
import { cn } from "@/lib/utils";
import { Opened } from "./opened";

export const metadata: Metadata = { title: "Website report" };

export default async function WebsiteReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await publicReport(token);
  if (!r?.result) notFound();
  const { org, result, host } = r;
  const { facts } = result;
  const n = tally(result.results);
  const fix = lines(result, false);
  const good = lines(result, true);
  const accent = org.color && /^#[0-9a-f]{6}$/i.test(org.color) ? org.color : DEFAULT_STYLE.accent;
  const h = HEADLINE.sign;
  const action = "inline-flex h-12 items-center justify-center rounded-md px-6 text-[16px] font-medium";
  return (
    <div style={pageTokens({ look: "light", type: "sign", accent }) as CSSProperties} className="@container -mx-3 -my-6 min-h-dvh bg-background px-5 py-8 text-foreground sm:-mx-6 sm:-my-10 sm:px-8 sm:py-14">
      <Opened token={token} />
      <article className="mx-auto max-w-[720px]">
        <p className="flex items-center gap-3 text-[15px] font-medium">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {org.logoUrl && <img src={org.logoUrl} alt="" className="max-h-10 max-w-32 object-contain" />}
          {org.name}
        </p>
        <h1 className={cn(h.face, h.hero, "mt-10 text-balance break-words")}>How {host} looks to a customer</h1>
        <p className="mt-5 max-w-[58ch] text-[17px] leading-relaxed text-muted-foreground">
          We opened your front page on {formatInTz(r.at, org.timezone, "MMMM d, yyyy")} and checked {n.of} things people run into before they call. {fix.length === 0 ? "All of them are in place." : `${n.good} ${n.good === 1 ? "is" : "are"} in place.`}
          {facts.thin && " Your site builds itself in the browser, so we could only check part of it."}
        </p>

        <figure className="mt-10">
          <figcaption className="mb-2 text-[14px] text-muted-foreground">About how you show up on Google</figcaption>
          <div className="rounded-lg border border-border bg-white px-5 py-4 sm:px-6 sm:py-5">
            <p className="truncate text-[13.5px] text-[#4d5156]">{host}</p>
            <p className="mt-1 text-[19px] leading-snug text-[#1a0dab] [overflow-wrap:anywhere]">{facts.title ? clip(facts.title, 62) : host}</p>
            {facts.description ? <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#4d5156]">{clip(facts.description, 158)}</p> : <p className="mt-2 rounded border border-dashed border-[#9aa0a6] px-3 py-2 text-[14px] text-[#4d5156]">Your description would go here. Without one, Google picks words from the page.</p>}
          </div>
        </figure>

        {fix.length > 0 && (
          <section className="mt-12">
            <h2 className={cn(h.face, h.head)}>Worth fixing</h2>
            <p className="mt-1.5 text-[15px] text-muted-foreground">Most important first.</p>
            <dl className="mt-4 divide-y divide-border border-y border-border">
              {fix.map((x) => (
                <div key={x.key} className="break-inside-avoid py-5">
                  <dt className="text-[17.5px] font-semibold leading-snug">{x.bad}</dt>
                  <dd className="mt-1.5 max-w-[62ch] text-[16px] leading-relaxed text-muted-foreground">{x.why}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {good.length > 0 && (
          <section className="mt-12">
            <h2 className={cn(h.face, h.head)}>Already in place</h2>
            <ul className="mt-4 grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
              {good.map((x) => (
                <li key={x.key} className="flex gap-2.5 text-[15.5px] leading-snug">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--page-ink)]" /> {x.good}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="mt-12 break-inside-avoid rounded-lg bg-surface-2 p-6 sm:p-8">
          <h2 className="text-[20px] font-semibold leading-snug">{fix.length ? "Want a hand with these?" : "Want to talk about what's next?"}</h2>
          <p className="mt-1.5 max-w-[52ch] text-[16px] leading-relaxed text-muted-foreground">{fix.length ? `This list is yours to keep, whoever does the work. ${org.name} can take it off your plate.` : `Your front page covers the basics. ${org.name} can help with bringing more people to it.`}</p>
          {!r.book && !org.phone && <p className="mt-3 text-[16px]">Just reply to the message this link came in.</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3 empty:hidden print:hidden">
            {r.book && (
              <a href={`/b/${r.book.slug}`} className={cn(action, "bg-primary text-primary-foreground")}>
                Pick a time to talk
              </a>
            )}
            {org.phone && (
              <a href={`tel:${org.phone}`} className={cn(action, r.book ? "border border-border-strong bg-surface" : "bg-primary text-primary-foreground")}>
                Call {formatPhone(org.phone)}
              </a>
            )}
          </div>
          {org.phone && <p className="mt-3 hidden text-[16px] print:block">Call {formatPhone(org.phone)}</p>}
        </section>
        <div className="mt-6 print:hidden">
          <PrintDocButton />
        </div>
      </article>
    </div>
  );
}

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "")} ...`);
