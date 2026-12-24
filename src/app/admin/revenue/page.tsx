import Link from "next/link";
import { revenueReport } from "@/server/domain/platform/revenue";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { BarChart } from "@/components/charts/bar-chart";
import { AreaChart } from "@/components/charts/area-chart";
import { formatMoney } from "@/lib/money";
import { requireStaffPage } from "../session";

export const metadata = { title: "Revenue" };

const monthLabel = (m: string, style: "short" | "long" = "short") =>
  new Date(`${m}-15T12:00:00Z`).toLocaleString("en-CA", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

export default async function Revenue() {
  const me = await requireStaffPage();
  const r = await revenueReport(me);
  const m = r.mrr;
  const change = r.mrrChange;
  const tiles: [string, string, string | null][] = [
    [
      "MRR",
      formatMoney(m.mrrCents),
      change
        ? `${change.cents >= 0 ? "+" : "−"}${formatMoney(Math.abs(change.cents))} in 30 days`
        : "Monthly recurring revenue",
    ],
    ["ARR", formatMoney(m.arrCents), "MRR × 12"],
    [
      "Income this month",
      r.stripe.available ? formatMoney(r.thisMonth) : "—",
      r.stripe.available
        ? `${formatMoney(r.lastMonth)} last month`
        : "Needs subscriptions on",
    ],
    [
      "Income, last 12 months",
      r.stripe.available ? formatMoney(r.last12) : "—",
      r.stripe.available ? `${formatMoney(r.ytd)} so far this year` : null,
    ],
  ];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight">Revenue</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          MRR is what paying businesses are billed each month after discounts.
          Income is what Stripe collected, before its fees.
        </p>
      </div>

      {!r.stripe.available && (
        <Alert tone="info">
          Subscriptions aren&apos;t switched on yet, so there&apos;s no income
          to show.{" "}
          <Link
            href="/settings/platform"
            className="font-medium underline underline-offset-4"
          >
            Turn them on
          </Link>
          .
        </Alert>
      )}
      {r.stripe.error && <Alert tone="warning">{r.stripe.error}</Alert>}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value, note]) => (
          <div
            key={label}
            className="rounded-xl border border-border bg-surface p-3.5"
          >
            <dt className="text-[12.5px] text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-[22px] font-semibold tabular tracking-tight">
              {value}
            </dd>
            {note && (
              <dd className="text-[12px] text-muted-foreground">{note}</dd>
            )}
          </div>
        ))}
      </dl>

      <Card>
        <CardHeader
          title="Income by month"
          description="Subscription payments collected, last 12 months."
        />
        <CardBody>
          {r.last12 === 0 ? (
            <p className="text-[13.5px] text-muted-foreground">
              No subscription payments in the last 12 months yet.
            </p>
          ) : (
            <BarChart
              ariaLabel="Income by month, last 12 months"
              valueFormat="moneyCompact"
              bars={r.income.map((x) => ({
                key: x.month,
                label: monthLabel(x.month),
                value: x.cents,
                tooltip: `${monthLabel(x.month, "long")}: ${formatMoney(x.cents)}`,
              }))}
            />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="MRR over time"
          description={
            r.history.length > 1
              ? "Saved once a day."
              : "Saved once a day from today, so the line fills in as days go by."
          }
        />
        <CardBody>
          {r.history.length > 1 ? (
            <AreaChart
              ariaLabel="MRR by day"
              points={r.history.map((h) => ({
                key: h.day,
                label: new Date(`${h.day}T12:00:00Z`).toLocaleDateString(
                  "en-CA",
                  { month: "short", day: "numeric", timeZone: "UTC" },
                ),
                value: h.mrrCents,
              }))}
            />
          ) : (
            <p className="text-[13.5px] text-muted-foreground">
              Today: {formatMoney(m.mrrCents)} from {m.paying} paying business
              {m.paying === 1 ? "" : "es"}.
            </p>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="MRR by plan" />
          <ul className="divide-y divide-border">
            {m.byPlan.map((p) => {
              const share = m.mrrCents ? p.mrrCents / m.mrrCents : 0;
              return (
                <li key={p.key} className="px-5 py-3 text-[13.5px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>
                      <span className="font-medium">{p.name}</span>{" "}
                      <span className="text-muted-foreground">
                        {p.price === null ? `${p.count} ${p.count === 1 ? "client" : "clients"}` : `${p.count} × ${formatMoney(p.price)}`}
                      </span>
                    </span>
                    <span className="tabular font-medium">
                      {formatMoney(p.mrrCents)}
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2"
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.round(share * 100)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <dl className="space-y-1.5 border-t border-border px-5 py-3 text-[13.5px]">
            <Row label="Paying businesses" value={String(m.paying)} />
            <Row
              label="Average per business"
              value={formatMoney(m.arpaCents)}
            />
            <Row
              label="Given away in discounts"
              value={`${formatMoney(m.discountCents)}/mo`}
            />
            {m.pastDue > 0 && (
              <Row
                label="Payment failed (still counted)"
                value={String(m.pastDue)}
              />
            )}
          </dl>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="On a trial" />
            <CardBody className="text-[13.5px]">
              <p>
                <span className="text-[22px] font-semibold tabular tracking-tight">
                  {formatMoney(m.pipelineCents)}
                </span>
                <span className="text-muted-foreground">/mo</span>
              </p>
              <p className="text-muted-foreground">
                If all {m.trialing} business{m.trialing === 1 ? "" : "es"} on a
                trial subscribe, MRR goes to{" "}
                {formatMoney(m.mrrCents + m.pipelineCents)}.
              </p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Top paying businesses"
              description="Last 12 months."
            />
            {r.top.length === 0 ? (
              <CardBody className="text-[13.5px] text-muted-foreground">
                No payments yet.
              </CardBody>
            ) : (
              <ol className="divide-y divide-border">
                {r.top.map((t, i) => (
                  <li
                    key={i}
                    className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-[13.5px]"
                  >
                    {t.id ? (
                      <Link
                        href={`/admin/businesses/${t.id}`}
                        className="min-w-0 truncate hover:underline"
                      >
                        {t.name}
                      </Link>
                    ) : (
                      <span className="min-w-0 truncate text-muted-foreground">
                        {t.name}
                      </span>
                    )}
                    <span className="tabular font-medium">
                      {formatMoney(t.cents)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}
