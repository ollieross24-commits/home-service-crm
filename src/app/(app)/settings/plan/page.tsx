import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { planOverview } from "@/server/domain/billing";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { RedirectButton } from "@/app/billing/redirect-button";
import { portalAction, subscribeAction } from "@/app/billing/actions";
import { IndustriesForm } from "../industries-form";
import { CancelButton, ChoosePlanButton, ResumeButton } from "./plan-buttons";

export const metadata: Metadata = { title: "Plan" };

const STATUS: Record<string, [string, "success" | "primary" | "warning" | "neutral"]> = {
  active: ["Active", "success"],
  trialing: ["Free trial", "primary"],
  past_due: ["Payment failed", "warning"],
  canceled: ["Cancelled", "neutral"],
  exempt: ["No charge", "success"],
  comped: ["Free", "success"],
  addon: ["Extra business", "primary"],
};

export default async function PlanSettings() {
  const actor = await requirePagePermission(["settings.view", "settings.billing"]);
  const p = await planOverview(actor);
  const tz = actor.timezone;
  const owner = can(actor, "settings.billing");
  const [label, tone] = STATUS[p.status] ?? [p.status, "neutral"];
  const sub = p.subscription;
  const price = p.discountPercent ? Math.round((p.plan.cents * (100 - p.discountPercent)) / 100) : p.plan.cents;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Your plan" actions={<Badge tone={tone}>{label}</Badge>} />
        <CardBody className="space-y-4 text-[13.5px]">
          {p.free ? (
            <p>This business isn&apos;t charged for Squall.</p>
          ) : p.status === "addon" ? (
            <p>
              This business is billed as an extra business on {p.paidBy ?? "your main business"}&apos;s plan. Switch to {p.paidBy ?? "that business"} to see the plan, change your card or cancel.
            </p>
          ) : (
            <>
              <div>
                <p className="text-[22px] font-semibold tracking-tight">{p.plan.name}</p>
                <p>
                  <span className="text-[17px] font-semibold tabular">{formatMoney(price, "CAD", { showCents: false })}</span>
                  <span className="text-muted-foreground"> a month</span>
                  {p.discountPercent ? (
                    <span className="text-muted-foreground">
                      {" "}
                      ({p.discountPercent}% off {formatMoney(p.plan.cents, "CAD", { showCents: false })}
                      {p.discountUntil ? ` until ${fmtTz(p.discountUntil, tz, "MMMM d, yyyy")}` : ""})
                    </span>
                  ) : null}
                </p>
              </div>
              <ul className="space-y-1">
                <li>
                  {p.client?.maxPeople ? `Covers up to ${p.client.maxPeople} ${p.client.maxPeople === 1 ? "person" : "people"}. ` : ""}
                  {p.people} active {p.people === 1 ? "person" : "people"} on your team.
                  {p.next && ` The plan moves to ${p.next.name} at ${p.next.from} people.`}
                </li>
                {p.client && <li>Your plan comes from {p.client.agency}. To change it, contact them{p.client.email ? <> at <a href={`mailto:${p.client.email}`} className="text-primary hover:underline">{p.client.email}</a></> : null}.</li>}
                {p.client && p.client.setupCents > 0 && <li>A one-time setup fee of {formatMoney(p.client.setupCents, "CAD")} is added to your first payment.</li>}
                {p.status === "trialing" && p.trialEndsAt && <li>Free trial until {fmtTz(p.trialEndsAt, tz, "MMMM d, yyyy")}.{p.enforced && " Subscribe any time; you keep the days that are left."}</li>}
                {sub?.cancelAtPeriodEnd && sub.periodEnd ? (
                  <li>Cancelled. You keep everything until {fmtTz(sub.periodEnd, tz, "MMMM d, yyyy")}, then it ends.</li>
                ) : (
                  p.periodEnd && p.status === "active" && <li>Renews {fmtTz(p.periodEnd, tz, "MMMM d, yyyy")}.</li>
                )}
                {p.plan.key === "squall_vending" && <li>Without a plan, your first vending location (its machines, stock and margins) stays free after the free trial.</li>}
              </ul>
              {p.message && (p.status === "past_due" || p.status === "canceled" || (p.status === "trialing" && p.locked)) && <Alert tone="warning">{p.message}</Alert>}
              {!p.enforced && <p className="text-muted-foreground">Subscriptions aren&apos;t switched on for Squall yet, so there&apos;s nothing to pay.</p>}
              {owner && p.enforced && (
                <div className="flex flex-wrap gap-2">
                  {(p.status === "trialing" || p.status === "canceled") && <RedirectButton action={subscribeAction}>Subscribe</RedirectButton>}
                  {p.customerId && (
                    <RedirectButton action={portalAction} variant="secondary">
                      Card and receipts
                    </RedirectButton>
                  )}
                  {sub && !sub.cancelAtPeriodEnd && (p.status === "active" || p.status === "past_due") && <CancelButton until={sub.periodEnd ? fmtTz(sub.periodEnd, tz, "MMMM d") : null} />}
                  {sub?.cancelAtPeriodEnd && <ResumeButton />}
                </div>
              )}
              {!owner && <p className="text-muted-foreground">Only the owner can change the plan.</p>}
            </>
          )}
        </CardBody>
      </Card>

      {!p.client && (
      <section aria-labelledby="plans" className="space-y-3">
        <div>
          <h2 id="plans" className="text-[15px] font-semibold">
            Plans
          </h2>
          <p className="text-[13px] text-muted-foreground">Service plans follow how many people are active on your team, so you never pay for seats you don&apos;t use. Vending-only businesses pay one flat price.</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {p.plans.map((x) => (
            <li key={x.key} className={`rounded-xl border p-4 ${x.current && !p.free && p.status !== "addon" ? "border-primary bg-primary-soft/40" : "border-border bg-surface"}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{x.name}</p>
                {x.current && !p.free && p.status !== "addon" && <Badge tone="primary">Your plan</Badge>}
              </div>
              <p className="mt-1">
                <span className="text-[20px] font-semibold tabular">{formatMoney(x.cents, "CAD", { showCents: false })}</span>
                <span className="text-[13px] text-muted-foreground"> /month</span>
              </p>
              <p className="text-[13px] text-muted-foreground">{x.people}</p>
              <ul className="mt-3 space-y-1 text-[13px]">
                {x.includes.map((f) => (
                  <li key={f} className="flex gap-1.5">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                    {f}
                  </li>
                ))}
              </ul>
              {!x.current && !p.free && p.status !== "addon" && (owner && x.choosable ? <ChoosePlanButton planKey={x.key} name={x.name.replace(/^Service · /, "")} /> : <p className="mt-3 text-[12.5px] text-muted-foreground">{x.choosable ? x.howTo : x.key === "squall_vending" || p.plan.key === "squall_vending" ? x.howTo : "Your team is too big for this plan."}</p>)}
            </li>
          ))}
        </ul>
        {owner && (
          <p className="text-[13px]">
            Pick any service plan your team fits in. If your team grows past it, it moves up to the next plan by itself. To manage people, go to{" "}
            <Link href="/team" className="text-primary hover:underline">
              Team
            </Link>
            . To switch between a service and a vending plan, change what your business does below.
          </p>
        )}
      </section>
      )}

      <IndustriesForm current={p.industries} canEdit={can(actor, "settings.manage")} canAdd={actor.roleKey === "owner"} />
    </div>
  );
}
