import type { Metadata } from "next";
import Link from "next/link";
import { addDays, format, parseISO } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listPayRuns, listRuleSets, myPayStubs, remittanceSummary, t4Summary } from "@/server/domain/payroll";
import { PageHeader, Alert } from "@/components/ui/misc";
import { todayIso } from "@/lib/dates";
import { teamPay } from "@/server/domain/people";
import { PayrollView } from "./payroll-view";

export const metadata: Metadata = { title: "Payroll" };

const STEP: Record<string, number> = { weekly: 7, biweekly: 14 };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ tab?: string; year?: string }> }) {
  const actor = await requirePagePermission(["payroll.view", "payroll.view_own"]);
  const sp = await searchParams;
  const today = todayIso(actor.timezone);
  const year = Number(sp.year) || Number(today.slice(0, 4));
  const manager = can(actor, "payroll.view");
  const mine = can(actor, "payroll.view_own") || manager ? await myPayStubs(actor).catch(() => []) : [];
  if (!manager) {
    return (
      <>
        <PageHeader title="My pay" description="Your approved pay stubs." />
        <PayrollView mode="employee" today={today} year={year} stubs={serStubs(mine)} />
      </>
    );
  }
  const [runs, rules, remits, t4, team] = await Promise.all([listPayRuns(actor), listRuleSets(actor), remittanceSummary(actor, year), t4Summary(actor, year), teamPay(actor, today)]);
  const last = runs.find((r) => r.run.status !== "void");
  let suggestion = { periodStart: today, periodEnd: format(addDays(parseISO(today), 13), "yyyy-MM-dd"), payDate: format(addDays(parseISO(today), 18), "yyyy-MM-dd"), frequency: "biweekly" };
  if (last && STEP[last.run.frequency]) {
    const start = addDays(parseISO(last.run.periodEnd), 1);
    const end = addDays(start, STEP[last.run.frequency] - 1);
    const lag = Math.max(0, Math.round((parseISO(last.run.payDate).getTime() - parseISO(last.run.periodEnd).getTime()) / 86400000));
    suggestion = { periodStart: format(start, "yyyy-MM-dd"), periodEnd: format(end, "yyyy-MM-dd"), payDate: format(addDays(end, lag), "yyyy-MM-dd"), frequency: last.run.frequency };
  }
  const verified = rules.filter((r) => r.r.verifiedAt);
  const hasCa = verified.some((r) => r.r.jurisdiction === "CA");
  const hasPe = verified.some((r) => r.r.jurisdiction !== "CA");
  return (
    <>
      <PageHeader title="Payroll" description="Pay the crew from approved time and completed jobs, with CPP, EI and tax from verified CRA rates." />
      {(!hasCa || !hasPe) && (
        <Alert tone="warning" title="Enter this year's CRA rates before approving payroll" className="mb-4">
          Deductions use the official CRA payroll formulas (guide T4127). The rates aren&apos;t built in — enter them from the guide under <Link className="underline" href="/payroll?tab=rates">Tax rates</Link> and mark them verified. Missing: {[!hasCa && "federal, CPP and EI", !hasPe && "provincial"].filter(Boolean).join(" and ")}.
        </Alert>
      )}
      <PayrollView
        mode="manager"
        today={today}
        year={year}
        tab={sp.tab ?? "runs"}
        perms={{ run: can(actor, "payroll.run"), approve: can(actor, "payroll.approve"), pay: can(actor, "payroll.pay") }}
        suggestion={suggestion}
        runs={runs.map((r) => ({ id: r.run.id, periodStart: r.run.periodStart, periodEnd: r.run.periodEnd, payDate: r.run.payDate, frequency: r.run.frequency, status: r.run.status, people: r.people, grossCents: Number(r.gross), netCents: Number(r.net), unpaidCents: Number(r.unpaid) }))}
        rules={rules.map((r) => ({ id: r.r.id, jurisdiction: r.r.jurisdiction, effectiveFrom: r.r.effectiveFrom, edition: r.r.edition, parameters: JSON.stringify(r.r.parameters, null, 2), sourceUrl: r.r.sourceUrl, verifiedAt: r.r.verifiedAt?.toISOString() ?? null, verifiedByName: r.verifiedByName }))}
        remittances={remits}
        t4={t4}
        stubs={serStubs(mine)}
        team={team}
      />
    </>
  );
}

function serStubs(rows: Awaited<ReturnType<typeof myPayStubs>>) {
  return rows.map((s) => ({
    id: s.stub.id,
    periodStart: s.run.periodStart,
    periodEnd: s.run.periodEnd,
    payDate: s.run.payDate,
    grossCents: s.stub.grossCents,
    netCents: s.stub.netCents,
    cppCents: s.stub.cppCents + s.stub.cpp2Cents,
    eiCents: s.stub.eiCents,
    taxCents: s.stub.federalTaxCents + s.stub.provincialTaxCents,
    hours: s.stub.hours,
    paidAt: s.stub.paidAt?.toISOString() ?? null,
    lines: s.lines.map((l) => ({ description: l.description, quantity: l.quantity, amountCents: l.amountCents })),
  }));
}
