import type { Metadata } from "next";
import { cache, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { publicPayRequest } from "@/server/domain/outbound/pay-requests";
import { PayForm } from "./form";

type Props = { params: Promise<{ token: string }> };
const load = cache(publicPayRequest);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load((await params).token);
  return { title: { absolute: r ? `Payment to ${r.org.name}` : "Page not found" }, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function PayRequestPage({ params }: Props) {
  const { token } = await params;
  const r = await load(token);
  if (!r) notFound();
  const money = (n: number) => formatMoney(n, r.currency);
  const contact: ReactNode = r.org.email ? (
    <a href={`mailto:${r.org.email}`} className="text-foreground underline underline-offset-4">
      {r.org.email}
    </a>
  ) : r.org.phone ? (
    <a href={`tel:+1${r.org.phone}`} className="tabular-nums text-foreground underline underline-offset-4">
      {formatPhone(r.org.phone)}
    </a>
  ) : null;
  const state = {
    open: null,
    paid: { title: `Paid${r.paidAt ? ` on ${formatInTz(r.paidAt, r.org.timezone, "MMMM d, yyyy")}` : ""}`, text: "Thank you. Your receipt comes by email." },
    refunded: { title: "This was refunded", text: "The money goes back to the card it was paid with. Banks can take a few days to show it." },
    canceled: { title: "There's nothing to pay", text: `${r.org.name} took this request back.` },
    checking: { title: "We're checking your payment", text: "You don't have to pay again. This page changes by itself." },
  }[r.state];
  return (
    <main className="mx-auto max-w-lg">
      <article className="rounded-lg border border-border bg-surface px-5 py-7 sm:px-9 sm:py-9">
        {r.org.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.org.logoUrl} alt={r.org.name} className="max-h-12 max-w-44 object-contain object-left" />
        ) : (
          <p className="text-[16px] font-semibold">{r.org.name}</p>
        )}
        <h1 className="mt-10 text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.015em] [overflow-wrap:anywhere] sm:text-[30px]">{r.what}</h1>
        {r.note && <p className="mt-3 whitespace-pre-line text-[15.5px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{r.note}</p>}
        <dl className="mt-7 space-y-2 border-t border-border pt-4 text-[15px]">
          {r.taxCents > 0 && (
            <>
              <Row label="Amount" value={money(r.amountCents)} />
              <Row label="Tax" value={money(r.taxCents)} />
            </>
          )}
          <div className="flex items-baseline justify-between gap-4 pt-1">
            <dt className="font-medium">Total</dt>
            <dd className="text-[26px] font-semibold tabular-nums tracking-[-0.015em]">{money(r.totalCents)}</dd>
          </div>
        </dl>
        {state ? (
          <div role="status" className="mt-6 rounded-md bg-surface-2 px-4 py-3.5">
            {r.state === "checking" && <AutoRefresh seconds={8} />}
            <p className="text-[15.5px] font-semibold">{state.title}</p>
            <p className="mt-0.5 text-[14.5px] text-muted-foreground">{state.text}</p>
          </div>
        ) : r.canPay ? (
          <PayForm token={token} total={money(r.totalCents)} needs={r.needs} us={r.org.name} />
        ) : (
          <p className="mt-6 rounded-md bg-surface-2 px-4 py-3.5 text-[14.5px]">Card payments aren&apos;t switched on right now. Please get in touch to pay another way.</p>
        )}
      </article>
      {contact && <p className="mt-5 px-1 text-[14px] text-muted-foreground">Something not right? Contact {r.org.name} at {contact}.</p>}
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-muted-foreground">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
