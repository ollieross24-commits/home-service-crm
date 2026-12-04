import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { isPlatformOwner, listDemoBusinesses } from "@/server/domain/platform";
import { billingReady, billingSetupInfo } from "@/server/integrations/billing";
import { platformEmail } from "@/server/integrations/email";
import { platformDomains } from "@/server/integrations/email/connect";
import { SQUALL_PLANS } from "@/lib/squall-plans";
import { formatMoney } from "@/lib/money";
import { BillingSetup, DemoBusinesses, SharedEmail } from "./panels";

export const metadata: Metadata = { title: "Squall admin" };

/** Platform-wide settings, for the platform owner only. */
export default async function PlatformPage() {
  const actor = await requirePagePermission(["settings.view"]);
  if (!(await isPlatformOwner(actor))) notFound();
  const [info, ready, email, demos] = await Promise.all([billingSetupInfo(), billingReady(), platformEmail(), listDemoBusinesses(actor.userId!)]);
  const domains = email ? await platformDomains().catch(() => []) : [];
  return (
    <div className="space-y-5">
      <DemoBusinesses demos={demos.map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt.toISOString() }))} currentId={actor.organizationId} />
      <BillingSetup
        ready={ready}
        mode={info.mode}
        keyPresent={info.keyPresent}
        savedAt={typeof info.saved?.at === "string" ? info.saved.at : null}
        plans={SQUALL_PLANS.map((p) => ({ name: p.name, people: p.people, price: formatMoney(p.cents) }))}
      />
      <SharedEmail connected={Boolean(email)} from={email?.from ?? null} fromEnv={Boolean(process.env.RESEND_API_KEY)} domains={domains} />
    </div>
  );
}
