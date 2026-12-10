import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { refreshStripeAccount } from "@/server/domain/billing";
import { cardAccountFor } from "@/server/domain/payments";
import { connectProvider } from "@/server/integrations/payments/connect";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { RedirectButton } from "@/app/billing/redirect-button";
import { connectStripeAction } from "@/app/billing/actions";

export const metadata: Metadata = { title: "Card payments" };

export default async function BillingSettings({ searchParams }: { searchParams: Promise<{ stripe?: string }> }) {
  const actor = await requirePagePermission(["settings.view", "settings.billing"]);
  const sp = await searchParams;
  // Re-read on return from onboarding, and on every visit so an account from the other Stripe mode gets cleared.
  if (sp.stripe === "return" || can(actor, "settings.billing")) await refreshStripeAccount(actor).catch(() => null);
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const owner = can(actor, "settings.billing");
  const cards = cardAccountFor(o);
  return (
    <div className="space-y-5">
      <Card data-tour="stripe">
        <CardHeader
          title="Take card payments (your Stripe)"
          description="Connect your own Stripe account so customers can pay invoices by card. The money goes straight to your Stripe account; Stripe's fees are charged to you by Stripe."
          actions={cards ? <Badge tone="success">Ready</Badge> : o.stripeAccountId ? <Badge tone="warning">Setup not finished</Badge> : <Badge>Not connected</Badge>}
        />
        <CardBody className="space-y-3 text-[13.5px]">
          {cards && cards.account === null && (
            <p>
              Card payments go into Squall&apos;s own Stripe account, because this is the platform owner&apos;s business. To have them go to this business&apos;s own Stripe instead, tap Connect Stripe.
            </p>
          )}
          {o.stripeAccountId && <p className="text-muted-foreground">Stripe account {o.stripeAccountId}</p>}
          {o.stripeAccountId && !o.stripeChargesEnabled && <Alert tone="warning">Stripe still needs a few details before you can take payments (business info, bank account, ID). Continue setup to finish.</Alert>}
          {!connectProvider().isConfigured() ? (
            <p className="text-muted-foreground">Stripe Connect isn&apos;t set up on this platform yet (the platform owner needs to add the Connect webhook).</p>
          ) : (
            owner && (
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
        <CardHeader title="Your Squall plan" description="What Squall costs, your card for it, and receipts are on the Plan page." />
        <CardBody>
          <Link href="/settings/plan" className="text-[13.5px] font-medium text-primary hover:underline">
            See your plan
          </Link>
        </CardBody>
      </Card>
    </div>
  );
}
