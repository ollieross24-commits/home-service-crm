import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getPayRun } from "@/server/domain/payroll";
import { PageHeader } from "@/components/ui/misc";
import { todayIso, formatDayRange, formatDay } from "@/lib/dates";
import { RunView } from "./run-view";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Pay run" };

export default async function PayRunPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("payroll.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getPayRun(actor, id).catch(() => null);
  if (!d) notFound();
  type Calc = { missingRules?: string[]; problems?: string[]; ruleSets?: string[] };
  return (
    <>
      <PageHeader title={`Pay run ${formatDayRange(d.run.periodStart, d.run.periodEnd)}`} description={`Pay date ${formatDay(d.run.payDate)} · ${codeWords(d.run.frequency)}${d.run.ruleSets.length ? ` · rates: ${d.run.ruleSets.join(", ")}` : ""}`} />
      <RunView
        today={todayIso(actor.timezone)}
        run={{ id: d.run.id, status: d.run.status }}
        perms={{ run: can(actor, "payroll.run"), approve: can(actor, "payroll.approve"), pay: can(actor, "payroll.pay") }}
        stubs={d.stubs.map((s) => {
          const c = s.stub.calculation as Calc;
          return {
            id: s.stub.id,
            userId: s.stub.userId,
            name: s.name,
            province: s.stub.province,
            hours: s.stub.hours,
            jobs: s.stub.jobsCompleted,
            grossCents: s.stub.grossCents,
            vacationCents: s.stub.vacationPayCents,
            cppCents: s.stub.cppCents + s.stub.cpp2Cents,
            eiCents: s.stub.eiCents,
            fedCents: s.stub.federalTaxCents,
            provCents: s.stub.provincialTaxCents,
            netCents: s.stub.netCents,
            employerCents: s.stub.employerCppCents + s.stub.employerCpp2Cents + s.stub.employerEiCents,
            missing: c.missingRules ?? [],
            problems: c.problems ?? [],
            paidAt: s.stub.paidAt?.toISOString().slice(0, 10) ?? null,
            paymentMethod: s.stub.paymentMethod,
            lines: s.lines.map((l) => ({ id: l.id, kind: l.kind, description: l.description, quantity: l.quantity, amountCents: l.amountCents })),
          };
        })}
      />
    </>
  );
}
