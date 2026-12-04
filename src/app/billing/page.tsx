import type { Metadata } from "next";
import { billingReady } from "@/server/integrations/billing";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { billingState } from "@/server/domain/billing";
import { Card, CardBody } from "@/components/ui/card";
import { RedirectButton } from "./redirect-button";
import { portalAction, subscribeAction } from "./actions";

export const metadata: Metadata = { title: "Subscription" };

/** Shown when a business's trial or subscription has ended. Nothing is deleted. */
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const st = billingState(o, new Date(), await billingReady());
  if (st.allowed && !sp.done) redirect("/dashboard");
  const owner = can(actor, "settings.billing");
  return (
    <div className="min-h-dvh bg-background px-3 py-10">
      <Card className="mx-auto max-w-md">
        <CardBody className="space-y-4 py-8 text-center">
          <h1 className="text-xl font-semibold">{o.name}</h1>
          {sp.done ? (
            <>
              <p>Thanks! Your subscription is being confirmed by Stripe — this usually takes a few seconds.</p>
              <Link href="/dashboard" className="text-primary hover:underline">
                Go to the dashboard
              </Link>
            </>
          ) : (
            <>
              <p className="text-muted-foreground">{st.message}. Your data is safe — subscribe to pick up right where you left off.</p>
              {owner ? (
                <div className="flex flex-col items-center gap-2">
                  <RedirectButton action={subscribeAction}>Subscribe</RedirectButton>
                  {o.billingCustomerId && (
                    <RedirectButton action={portalAction} variant="secondary">
                      Update card or billing
                    </RedirectButton>
                  )}
                </div>
              ) : (
                <p className="text-[13.5px]">Ask the account owner to renew the subscription.</p>
              )}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
