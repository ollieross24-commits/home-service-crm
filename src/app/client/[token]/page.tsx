import type { Metadata } from "next";
import { cache, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, Image as ImageIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { fileSize } from "@/lib/shared-files";
import { cn } from "@/lib/utils";
import { clientPage, type ClientPage } from "@/server/domain/outbound/portal";
import { ClientFrame, Lead, Reach, Title } from "../frame";
import { AskAgain, Seen } from "../parts";
import { SendFiles, SentNote } from "./send-files";

type Props = { params: Promise<{ token: string }> };
const load = cache((token: string) => clientPage(token));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await load((await params).token);
  return { title: { absolute: d ? `Your page | ${d.org.name}` : "Page not found" } };
}

/** Everything one client has with the agency. What waits for them comes first, with the button that settles it. */
export default async function ClientPageView({ params }: Props) {
  const { token } = await params;
  const d = await load(token);
  if (!d) notFound();
  if (d.gone)
    return (
      <ClientFrame org={d.org}>
        <div className="max-w-[32rem]">
          <Title>This link doesn&apos;t work any more</Title>
          <Lead>{d.off ? `${d.org.name} closed this page. Get in touch if you still need something from it.` : `${d.org.name} replaced it with a new one. Look for it in your email, or have it sent to you again.`}</Lead>
          {!d.off && (
            <div className="mt-8">
              <AskAgain slug={d.org.slug} name={d.org.name} />
            </div>
          )}
          <div className="mt-8 border-t border-border pt-5">
            <Reach org={d.org} />
          </div>
        </div>
      </ClientFrame>
    );

  const day = (x: Date | string) => formatInTz(x, d.timezone, "MMMM d, yyyy");
  /** A calendar day with no time on it. */
  const on = (x: string) => formatInTz(`${x}T12:00:00Z`, "UTC", "MMMM d, yyyy");
  const waiting = waitingOn(d, on);
  const quietBills = d.bills.filter((b) => !b.nowDue && !b.soon);
  const read = d.proposals.filter((p) => p.state !== "sent");
  const empty = !waiting.length && !d.meetings.length && !d.plans.length && !quietBills.length && !d.orders.length && !read.length && !d.courses.length && !d.files.length && !d.sent.length;
  return (
    <ClientFrame org={d.org}>
      <Seen token={token} />
      <Title>{d.company}</Title>
      <Lead>{empty ? `This is your private page with ${d.org.name}. Proposals, payments, meetings and files show up here as you get them.` : `What you have with ${d.org.name}, in one place.`}</Lead>
      <SentNote name={d.org.name} />

      <div className={empty ? "mt-9 max-w-[32rem] space-y-10" : "mt-9 grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_15rem]"}>
        <div className="min-w-0 space-y-11">
          {waiting.length > 0 && (
            <section aria-labelledby="cp-waiting" className="rounded-xl border border-border bg-surface px-5 pb-1.5 pt-5 sm:px-6">
              <h2 id="cp-waiting" className="text-[19px] font-semibold">
                Waiting for you
              </h2>
              <ul className="mt-2 divide-y divide-border">
                {waiting.map((w) => (
                  <li key={w.key} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4">
                    <div className="min-w-0 flex-[1_1_14rem]">
                      <p className="break-words text-[16.5px] font-medium">{w.title}</p>
                      <p className="mt-0.5 text-[15px] text-muted-foreground">{w.why}</p>
                    </div>
                    {w.url ? (
                      <a href={w.url} className={buttonVariants({ size: "lg" })} aria-label={`${w.act}: ${w.title}`}>
                        {w.act}
                      </a>
                    ) : (
                      <SendFiles token={token} request={w.key} about={w.title} label={w.act} main />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d.meetings.length > 0 && (
            <Part title="Meetings">
              {d.meetings.map((m) => (
                <Line key={m.url} href={m.url} title={m.title} sub={`${formatInTz(m.startsAt, m.timezone, "EEEE, MMMM d 'at' h:mm a")} ${zone(m.startsAt, m.timezone)}${m.how ? `, ${m.how.toLowerCase()}` : ""}${m.more ? `. ${m.more}` : ""}`} end="See or change" />
              ))}
            </Part>
          )}

          {d.plans.length > 0 && (
            <Part title="Regular payments">
              {d.plans.map((s) => (
                <Line
                  key={s.url}
                  href={s.url}
                  title={s.name}
                  sub={s.state === "late" ? "The last payment didn't go through" : s.state === "stopping" ? (s.paidUntil ? `Stops on ${day(s.paidUntil)}` : "Stops after this one") : `${s.paidUntil ? `Next payment ${day(s.paidUntil)}` : "Active"}${s.left ? `, ${s.left} to go` : ""}`}
                  end={`${formatMoney(s.totalCents, s.currency)} a ${s.every}`}
                />
              ))}
            </Part>
          )}

          {(quietBills.length > 0 || d.orders.length > 0) && (
            <Part title="Invoices and receipts" foot={d.moreOrders ? "Older receipts are in your email." : null}>
              {quietBills.map((b) => (
                <Line key={b.url} href={b.url} title={`Invoice ${b.number}, ${b.title}`} sub={b.refunded ? "Refunded" : b.left ? `${formatMoney(b.left, b.currency)} left${b.due ? `, due ${on(b.due)}` : ""}` : "Paid"} end={formatMoney(b.total, b.currency)} />
              ))}
              {d.orders.map((o) => (
                <Line key={o.url} href={o.url} title={`${o.name}${o.more ? ` and ${o.more} more` : ""}`} sub={`${o.refunded ? "Refunded" : `Paid ${o.paidAt ? day(o.paidAt) : ""}`.trim()}${o.number ? `, order ${o.number}` : ""}`} end={formatMoney(o.totalCents, o.currency)} />
              ))}
            </Part>
          )}

          {read.length > 0 && (
            <Part title="Proposals">
              {read.map((p) => (
                <Line key={p.url} href={p.url} title={p.title} sub={p.state === "signed" ? `Signed ${p.closedAt ? day(p.closedAt) : ""}`.trim() : p.state === "declined" ? `You turned it down${p.closedAt ? ` on ${day(p.closedAt)}` : ""}` : `Ran out${p.validUntil ? ` on ${on(p.validUntil)}` : ""}. Ask for a new one if you still want it`} />
              ))}
            </Part>
          )}

          {d.courses.length > 0 && (
            <Part title="Courses">
              {d.courses.map((c) => (
                <Line key={c.url} href={c.url} title={c.title} sub={`${c.state === "done" ? "Finished" : c.state === "going" ? "Started" : "Not started yet"}, for ${c.name}`} />
              ))}
            </Part>
          )}

          {d.files.length > 0 && (
            <Part title="Files">
              {d.files.map((f) => (
                <Line
                  key={f.id}
                  href={`/client/${token}/file/${f.id}`}
                  file
                  icon={f.type === "application/pdf" ? <FileText /> : <ImageIcon />}
                  title={f.name}
                  sub={`${fileSize(f.bytes)}, shared ${day(f.at!)}`}
                />
              ))}
            </Part>
          )}

          <section aria-labelledby="cp-send">
            <h2 id="cp-send" className={cn("text-[17px] font-semibold", d.sent.length > 0 && "border-b border-border pb-2.5")}>
              {d.sent.length ? "Files you sent" : `Send ${d.org.name} a file`}
            </h2>
            {d.sent.length > 0 && (
              <ul className="divide-y divide-border">
                {d.sent.map((f) => (
                  <li key={f.id} className="py-3">
                    <p className="break-words text-[16px] font-medium">{f.name}</p>
                    <p className="mt-0.5 break-words text-[14.5px] text-muted-foreground">{`${f.what ? `${f.what}, sent` : "Sent"} ${day(f.at)}`}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className={cn("max-w-[60ch] text-[15.5px] leading-relaxed text-muted-foreground", d.sent.length ? "border-t border-border pt-4" : "mt-1")}>{d.sent.length ? "Something else to send? PDFs and pictures, up to 4 MB each." : "PDFs and pictures, up to 4 MB each."}</p>
            <div className="mt-3">
              <SendFiles token={token} label="Choose files" />
            </div>
          </section>
        </div>

        <aside aria-labelledby="cp-questions" className={empty ? "border-t border-border pt-8" : "max-lg:border-t max-lg:border-border max-lg:pt-8"}>
          <h2 id="cp-questions" className="text-[17px] font-semibold">
            Questions?
          </h2>
          <p className="mt-1 text-[15.5px] leading-relaxed text-muted-foreground">{d.contact ? `${d.contact} looks after you at ${d.org.name}.` : `Get in touch with ${d.org.name}.`}</p>
          <div className="mt-2">
            <Reach org={d.org} />
          </div>
          <p className="mt-5 text-[14px] leading-relaxed text-muted-foreground">Anybody with the link to this page can open it. Only pass it on to people at {d.company} who should see all of this.</p>
        </aside>
      </div>
    </ClientFrame>
  );
}

type Waiting = { key: string; title: string; why: string; act: string; /** Null for a file to send, which happens right here. */ url: string | null };
/** What only they can settle: first what's late, then money, then what's there to read. */
function waitingOn(d: ClientPage, on: (day: string) => string): Waiting[] {
  return [
    ...d.plans.filter((s) => s.state === "late").map((s) => ({ key: s.url, title: s.name, why: `The payment of ${formatMoney(s.totalCents, s.currency)} didn't go through`, act: "Update your card", url: s.url })),
    ...d.bills.filter((b) => b.nowDue || b.soon).map((b) => ({ key: b.url, title: b.title, why: b.nowDue ? `${formatMoney(b.nowDue, b.currency)} is due now, as agreed when you signed` : `Invoice ${b.number}: ${formatMoney(b.left, b.currency)}${b.due ? ` ${b.late ? "was" : "is"} due ${on(b.due)}` : " to pay"}`, act: "Pay", url: b.url })),
    ...d.requests.map((r) => ({ key: r.url, title: r.what, why: `${formatMoney(r.totalCents, r.currency)} to pay`, act: "Pay", url: r.url })),
    ...d.proposals.filter((p) => p.state === "sent").map((p) => ({ key: p.url, title: p.title, why: p.validUntil ? `A proposal to read and answer by ${on(p.validUntil)}` : "A proposal to read and answer", act: "Read it", url: p.url })),
    ...d.asked.map((a) => ({ key: a.id, title: a.what, why: "A file to send", act: "Choose files", url: null })),
  ];
}

const zone = (d: Date, tz: string) => new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? tz;

function Part({ title, foot, children }: { title: string; foot?: string | null; children: ReactNode }) {
  return (
    <section>
      <h2 className="border-b border-border pb-2.5 text-[17px] font-semibold">{title}</h2>
      <ul className="divide-y divide-border">{children}</ul>
      {foot && <p className="pt-3 text-[14.5px] text-muted-foreground">{foot}</p>}
    </section>
  );
}

function Line({ href, title, sub, end, icon, file }: { href: string; title: string; sub: string; end?: string; icon?: ReactNode; /** Opens in a new tab, so the page stays. */ file?: boolean }) {
  return (
    <li>
      <a href={href} {...(file ? { target: "_blank", rel: "noreferrer" } : {})} className="group flex min-h-16 items-center gap-4 py-3">
        {icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-5" aria-hidden>{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[16px] font-medium underline-offset-4 group-hover:underline">{title}</span>
          <span className="mt-0.5 block text-[14.5px] text-muted-foreground">{sub}</span>
        </span>
        {end && <span className="shrink-0 text-right text-[15px] tabular-nums">{end}</span>}
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </a>
    </li>
  );
}
