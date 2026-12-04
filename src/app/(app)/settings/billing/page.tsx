import type { Metadata } from "next";
import { billingReady } from "@/server/integrations/billing";
import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { billingState, currentPlan, freeStatus, refreshStripeAccount } from "@/server/domain/billing";
import { formatMoney } from "@/lib/money";
import { cardAccountFor } from "@/server/domain/payments";
import { connectProvider } from "@/server/integrations/payments/connect";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { fmtTz } from "@/lib/tz-input";
import { RedirectButton } from "@/app/billing/redirect-button";
import { connectStripeAction, portalAction, subscribeAction } from "@/app/billing/actions";

export const metadata: Metadata = { title: "Payments & subscription" };

export default async function BillingSettings({ searchParams }: { searchParams: Promise<{ stripe?: string }> }) {
  const actor = await requirePagePermission(["settings.view", "settings.billing"]);
  const sp = await searchParams;
  if (sp.stripe === "return") await refreshStripeAccount(actor).catch(() => null);
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const st = billingState(o, new Date(), await billingReady());
  const plan = await currentPlan(o.id);
  const owner = can(actor, "settings.billing");
  const cards = cardAccountFor(o);
  const tz = actor.timezone;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Take card payments (your Stripe)"
          description="Connect your own Stripe account so customers can pay invoices by card. The money goes straight to your Stripe account; Stripe's fees are charged to you by Stripe."
          actions={cards ? <Badge tone="success">Ready</Badge> : o.stripeAccountId ? <Badge tone="warning">Setup not finished</Badge> : <Badge>Not connected</Badge>}
        />
        <CardBody className="space-y-3 text-[13.5px]">
          {cards && cards.account === null && <p>Card payments use this platform&apos;s own Stripe account (platform owner).</p>}
          {o.stripeAccountId && <p className="text-muted-foreground">Stripe account {o.stripeAccountId}</p>}
          {o.stripeAccountId && !o.stripeChargesEnabled && <Alert tone="warning">Stripe still needs a few details before you can take payments (business info, bank account, ID). Continue setup to finish.</Alert>}
          {!connectProvider().isConfigured() ? (
            <p className="text-muted-foreground">Stripe Connect isn&apos;t set up on this platform yet (the platform owner needs to add the Connect webhook).</p>
          ) : (
            owner &&
            !(cards && cards.account === null) && (
              <div className="flex flex-wrap gap-2">
                <RedirectButton action={connectStripeAction}>{o.stripeAccountId ? (o.stripeChargesEnabled ? "Update Stripe details" : "Continue Stripe setup") : "Connect Stripe"}</RedirectButton>
                {o.stripeChargesEnabled && (
                  <a href="https://dashboard.stripe.com/" target="_blank" rel="noreferrer" className="inline-flex items-center rounded-md border border-border px-3 text-[13.5px] hover:bg-surface-2">
                    Open Stripe dashboard
                  </a>
                )}
              </div>
            )
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Your Squall subscription"
          actions={<Badge tone={st.status === "active" || freeStatus(st.status) ? "success" : st.status === "trialing" ? "primary" : "warning"}>{freeStatus(st.status) ? "No charge" : st.status.replace("_", " ")}</Badge>}
        />
        <CardBody className="space-y-3 text-[13.5px]">
          {freeStatus(st.status) && <p>This business isn&apos;t charged.</p>}
          {st.status === "trialing" && o.trialEndsAt && <p>Free trial until {fmtTz(o.trialEndsAt, tz, "MMMM d, yyyy")}. Subscribe any time — your remaining trial days are kept.</p>}
          {st.status === "active" && o.billingPeriodEnd && <p>Renews {fmtTz(o.billingPeriodEnd, tz, "MMMM d, yyyy")}.</p>}
          {st.message && st.status !== "trialing" && !freeStatus(st.status) && <Alert tone="warning">{st.message}</Alert>}
          {!freeStatus(st.status) && (
            <p>
              Your plan: <span className="font-semibold">{plan.plan.name}</span> · {formatMoney(plan.plan.cents, "CAD", { showCents: false })} a month ({plan.plan.people.toLowerCase()}). You have {plan.people} active {plan.people === 1 ? "person" : "people"}; the plan moves up or down on its own as your team changes.
              {plan.plan.key === "squall_vending" && " Without it, your first vending location (its machines, stock and margins) stays free after the 14-day trial."}
            </p>
          )}
          {!st.enforced && !freeStatus(st.status) && <p className="text-muted-foreground">Subscriptions aren&apos;t switched on for this platform yet, so there&apos;s nothing to pay.</p>}
          {owner && st.enforced && !freeStatus(st.status) && (
            <div className="flex flex-wrap gap-2">
              {st.status !== "active" && st.status !== "past_due" && <RedirectButton action={subscribeAction}>Subscribe</RedirectButton>}
              {o.billingCustomerId && (
                <RedirectButton action={portalAction} variant="secondary">
                  Manage billing (card, receipts, cancel)
                </RedirectButton>
              )}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
