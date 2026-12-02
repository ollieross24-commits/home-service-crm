import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { addDays } from "date-fns";
import { requireActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listMembers } from "@/server/domain/team";
import {
  getEmployeeProfile,
  listPayRates,
  teamSchedule,
} from "@/server/domain/people";
import { PageHeader } from "@/components/ui/misc";
import { todayIso } from "@/lib/dates";
import { PersonView } from "./person-view";

export const metadata: Metadata = { title: "Team member" };

export default async function PersonPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const actor = await requireActor();
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) notFound();
  const self = userId === actor.userId;
  if (!self && !can(actor, "team.view")) notFound();
  const members = can(actor, "team.view") ? await listMembers(actor) : [];
  const member = members.find((m) => m.userId === userId);
  if (!self && !member) notFound();
  const manager = can(actor, "team.manage") || can(actor, "payroll.run");
  const seeProfile =
    self || can(actor, "payroll.view") || can(actor, "team.manage");
  const seeRates = self || can(actor, "payroll.view");
  const today = todayIso(actor.timezone);
  const now = new Date();
  const [profile, rates, sched] = await Promise.all([
    seeProfile ? getEmployeeProfile(actor, userId) : null,
    seeRates ? listPayRates(actor, userId) : [],
    can(actor, "team.view") || can(actor, "team.time_clock")
      ? teamSchedule(
          actor,
          addDays(now, -30),
          addDays(now, 365),
          todayIso(actor.timezone).slice(0, 8) + "01",
          "9999-12-31",
        )
      : null,
  ]);
  const name = member?.name ?? actor.userName;
  return (
    <>
      <PageHeader
        title={name}
        description={[member?.roleName, member?.title, member?.email]
          .filter(Boolean)
          .join(" · ")}
      />
      <PersonView
        userId={userId}
        self={self}
        today={today}
        perms={{
          manager,
          payrollRun: can(actor, "payroll.run"),
          sensitive: can(actor, "payroll.sensitive_view"),
          teamManage: can(actor, "team.manage"),
          seeProfile,
          seeRates,
        }}
        profile={
          profile
            ? {
                province: profile.province,
                employeeNumber: profile.employeeNumber,
                hireDate: profile.hireDate,
                birthDate: profile.birthDate,
                hasSin: profile.hasSin,
                sin: profile.sin,
                sinLast3: profile.sinLast3,
                td1Federal: profile.td1FederalClaimCents,
                td1Provincial: profile.td1ProvincialClaimCents,
                additionalTax: profile.additionalTaxCents,
                cppExempt: profile.cppExempt,
                eiExempt: profile.eiExempt,
                vacationBps: profile.vacationPayBps,
              }
            : null
        }
        rates={rates.map((r) => ({
          id: r.id,
          kind: r.kind,
          amount: r.amount,
          effectiveFrom: r.effectiveFrom,
          effectiveTo: r.effectiveTo,
          note: r.note,
        }))}
        availability={(sched?.availability ?? [])
          .filter((a) => a.userId === userId)
          .map((a) => ({
            weekday: a.weekday,
            start: a.startTime.slice(0, 5),
            end: a.endTime.slice(0, 5),
          }))}
        timeOff={(sched?.timeOff ?? [])
          .filter((t) => t.userId === userId)
          .map((t) => ({
            id: t.id,
            startsOn: t.startsOn,
            endsOn: t.endsOn,
            reason: t.reason,
            status: t.status,
          }))}
      />
    </>
  );
}
