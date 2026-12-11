import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, CheckCircle2, Clock, MapPin, Phone, Mail } from "lucide-react";
import { getPublicJob, type PublicPerson } from "@/server/domain/jobs/public";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { windowLabel, windowSentence } from "@/lib/booking-windows";
import { BeforeAfter } from "@/components/crm/before-after";
import { publicJobPairs } from "@/server/domain/files/pairs";
import { DEFAULT_BA_LAYOUT, isBaLayout } from "@/lib/before-after";
import { ConfirmBooking } from "./confirm-button";

export const metadata: Metadata = { title: "Your booking" };

const STATUS: Record<string, string> = {
  unscheduled: "Time to be confirmed",
  scheduled: "Booked",
  rescheduled: "Being rescheduled",
  en_route: "On the way",
  started: "Underway",
  completed: "Done",
  cancelled: "Cancelled",
};

export default async function PublicJobPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await getPublicJob(token);
  if (!d) notFound();
  const tz = d.org.timezone;
  const j = d.job;
  const pairs = await publicJobPairs(token);
  const baLayout = isBaLayout(d.org.beforeAfter) ? d.org.beforeAfter : DEFAULT_BA_LAYOUT;
  const canConfirm = j.status === "scheduled" && !j.confirmedAt;
  // A time the customer asked for online isn't booked until the business confirms it.
  const waiting = j.onlineRequestStatus === "pending" && j.status === "unscheduled" && !!j.requestedStart && !!j.arrivalWindowMinutes;
  const window = j.arrivalWindowMinutes && j.startsAt && ["scheduled", "rescheduled"].includes(j.status) && j.onlineRequestStatus === "confirmed" ? j.arrivalWindowMinutes : null;
  const addr = d.address ? [d.address.line1, d.address.line2, [d.address.city, d.address.province].filter(Boolean).join(", "), d.address.postalCode].filter(Boolean).join(", ") : null;

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-10">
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
          <h1 className="text-[21px] font-semibold tracking-tight">{d.customer?.firstName ? `${d.customer.firstName}, here's your booking` : "Your booking"}</h1>
        </div>
      </header>

      {d.org.demo && <p className="rounded-lg bg-primary-soft px-3 py-2 text-[13px] text-primary-soft-foreground">This is a demo business. Everything on this page is made up.</p>}

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] text-muted-foreground">Job #{j.number}</p>
            <h2 className="mt-0.5 text-[18px] font-semibold leading-snug">{j.title ?? "Your service"}</h2>
          </div>
          <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[12.5px] font-medium">{waiting ? "Waiting for confirmation" : j.confirmedAt && j.status === "scheduled" ? "Confirmed" : (STATUS[j.status] ?? j.status)}</span>
        </div>
        <dl className="mt-4 space-y-2.5 text-[14.5px]">
          {waiting ? (
            <Fact icon={<CalendarDays />} label="You asked for">
              {windowSentence(j.requestedStart!, j.arrivalWindowMinutes!, tz)}
            </Fact>
          ) : (
            <Fact icon={<CalendarDays />} label="When">
              {j.startsAt ? formatInTz(j.startsAt, tz, "EEEE, MMMM d, yyyy") : "We'll be in touch to set a time"}
            </Fact>
          )}
          {j.startsAt && window ? (
            <Fact icon={<Clock />} label="Arriving">
              Between {windowLabel(j.startsAt, window, tz).replace(" – ", " and ")}
            </Fact>
          ) : (
            j.startsAt && (
              <Fact icon={<Clock />} label="Time">
                {formatInTz(j.startsAt, tz, "h:mm a")}
                {j.endsAt ? ` – ${formatInTz(j.endsAt, tz, "h:mm a")}` : ""}
              </Fact>
            )
          )}
          {addr && (
            <Fact icon={<MapPin />} label="Where">
              {addr}
            </Fact>
          )}
        </dl>
        {waiting && <p className="mt-4 rounded-lg bg-primary-soft px-3 py-2.5 text-[13.5px] text-primary-soft-foreground">{d.org.name} will reach out to confirm this time. It isn&apos;t booked until you hear from them.</p>}
        {j.instructions && <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2.5 text-[13.5px]">{j.instructions}</p>}
      </section>

      {(d.crew.length > 0 || d.bookedBy) && (
        <section aria-labelledby="who" className="space-y-3">
          <h2 id="who" className="text-[15px] font-semibold">
            Who&apos;s looking after you
          </h2>
          {d.crew.map((p, i) => (
            <PersonCard key={i} p={p} role={d.crew.length > 1 ? "On your crew" : "Doing the work"} />
          ))}
          {d.bookedBy && !d.crew.some((c) => c.name === d.bookedBy!.name) && <PersonCard p={d.bookedBy} role="Booked your job" />}
        </section>
      )}

      <section aria-labelledby="price" className="rounded-2xl border border-border bg-surface">
        <h2 id="price" className="px-5 pt-4 text-[15px] font-semibold">
          Price
        </h2>
        <ul className="divide-y divide-border px-5">
          {d.items.map((it, i) => (
            <li key={i} className="flex items-start justify-between gap-3 py-3 text-[14px]">
              <span className="min-w-0">
                {it.name}
                {Number(it.quantity) !== 1 && <span className="text-muted-foreground"> × {Number(it.quantity)}</span>}
                {it.description && <span className="block text-[12.5px] text-muted-foreground">{it.description}</span>}
              </span>
              <span className="shrink-0 tabular">{formatMoney(Math.round(Number(it.quantity) * it.unitPriceCents))}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t border-border px-5 py-3 text-[14px]">
          <Row label="Subtotal" value={formatMoney(j.subtotalCents)} />
          {j.discountCents > 0 && <Row label="Discount" value={`−${formatMoney(j.discountCents)}`} />}
          {j.taxCents > 0 && <Row label="Tax" value={formatMoney(j.taxCents)} />}
          <Row label="Total" value={formatMoney(j.totalCents)} strong />
        </dl>
        {d.invoiceToken && (
          <div className="border-t border-border px-5 py-3">
            <Link href={`/p/invoice/${d.invoiceToken}`} className="text-[14px] font-medium text-primary underline-offset-4 hover:underline">
              {j.paymentStatus === "paid" ? "See your receipt" : "View and pay your invoice"}
            </Link>
          </div>
        )}
      </section>

      {pairs.length > 0 && (
        <section aria-labelledby="before-after" className="rounded-2xl border border-border bg-surface px-5 py-4">
          <h2 id="before-after" className="text-[15px] font-semibold">
            {pairs.length === 1 ? "Before and after" : "Before and after photos"}
          </h2>
          <BeforeAfter
            className="mt-3"
            layout={baLayout}
            pairs={pairs.map((p) => ({ before: `/p/job/${token}/photo/${p.before}`, after: `/p/job/${token}/photo/${p.after}` }))}
          />
        </section>
      )}

      {d.terms && (
        <section aria-labelledby="terms" className="rounded-2xl border border-border bg-surface px-5 py-4">
          <h2 id="terms" className="text-[15px] font-semibold">
            Terms
          </h2>
          <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-muted-foreground">{d.terms}</p>
        </section>
      )}

      {canConfirm ? (
        <ConfirmBooking token={token} hasTerms={Boolean(d.terms)} />
      ) : (
        j.confirmedAt && (
          <p className="flex items-center gap-2 text-[14px] text-success">
            <CheckCircle2 className="size-5" aria-hidden /> You confirmed this booking on {formatInTz(j.confirmedAt, tz, "MMMM d")}.
          </p>
        )
      )}

      <footer className="space-y-1.5 border-t border-border pt-4 text-[13.5px] text-muted-foreground">
        <p>Questions or need to change something? Contact {d.org.name}.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {d.org.phone && (
            <a href={`tel:${d.org.phone}`} className="inline-flex items-center gap-1.5 text-primary">
              <Phone className="size-4" aria-hidden /> {d.org.phone}
            </a>
          )}
          {d.org.email && (
            <a href={`mailto:${d.org.email}`} className="inline-flex items-center gap-1.5 text-primary">
              <Mail className="size-4" aria-hidden /> {d.org.email}
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}

function Fact({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-muted-foreground [&>svg]:size-[18px]" aria-hidden>
        {icon}
      </span>
      <dt className="sr-only">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between pt-1 text-[16px] font-semibold" : "flex justify-between text-muted-foreground"}>
      <dt>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}

function PersonCard({ p, role }: { p: PublicPerson; role: string }) {
  return (
    <div className="flex gap-4 rounded-2xl border border-border bg-surface p-4">
      {p.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.photoUrl} alt={`Photo of ${p.name}`} className="size-16 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="grid size-16 shrink-0 place-items-center rounded-full bg-surface-2 text-[22px] font-semibold text-muted-foreground" aria-hidden>
          {p.name.slice(0, 1)}
        </span>
      )}
      <div className="min-w-0">
        <p className="text-[12.5px] text-muted-foreground">{role}</p>
        <p className="text-[16px] font-semibold">{p.name}</p>
        {(p.title || p.years) && (
          <p className="text-[13px] text-muted-foreground">
            {[p.title, p.years ? `${p.years} year${p.years === 1 ? "" : "s"} in the trade` : null].filter(Boolean).join(" · ")}
          </p>
        )}
        {p.bio && <p className="mt-1.5 text-[13.5px] leading-relaxed">{p.bio}</p>}
      </div>
    </div>
  );
}
