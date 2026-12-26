import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { isPlatformOwner, listDemoBusinesses } from "@/server/domain/platform";
import { billingReady, billingSetupInfo } from "@/server/integrations/billing";
import { gmailAccount, platformEmail } from "@/server/integrations/email";
import { hookSettings } from "@/server/integrations/email/hook";
import { replySettings } from "@/server/integrations/email/replies";
import { platformDomains } from "@/server/integrations/email/connect";
import { SQUALL_PLANS } from "@/lib/squall-plans";
import { formatMoney } from "@/lib/money";
import { AiConnect } from "../integrations/connect-panels";
import { personalAiReady } from "@/server/domain/ai";
import { connectMyAiAction, disconnectMyAiAction } from "./actions";
import { BillingSetup, DemoBusinesses, EmailProblems, EmailReplies, SharedEmail } from "./panels";

export const metadata: Metadata = { title: "Squall admin" };

/** Platform-wide settings, for the platform owner only. */
export default async function PlatformPage() {
  const actor = await requirePagePermission(["settings.view"]);
  if (!(await isPlatformOwner(actor))) notFound();
  const [info, ready, email, demos, replies, hook] = await Promise.all([billingSetupInfo(), billingReady(), platformEmail(), listDemoBusinesses(actor.userId!), replySettings(), hookSettings()]);
  const domains = email ? await platformDomains().catch(() => []) : [];
  return (
    <div className="space-y-5">
      <p className="rounded-lg bg-primary-soft px-4 py-3 text-body text-primary-soft-foreground">
        Manage businesses, people, discounts, bans and staff in the{" "}
        <Link href="/admin" className="font-medium underline underline-offset-4">
          admin console
        </Link>
        .
      </p>
      <DemoBusinesses demos={demos.map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt.toISOString() }))} currentId={actor.organizationId} />
      <AiConnect
        title="Your AI key"
        description="Turns on the AI in every business you open, for your sign-in only. The people you give it to in the admin console use this key too, each with their own separate AI."
        canManage
        connected={await personalAiReady(actor)}
        connect={connectMyAiAction}
        disconnect={disconnectMyAiAction}
      />
      <p className="text-small text-muted-foreground">
        Choose who else has the AI under{" "}
        <Link href="/admin/ai" className="font-medium text-primary underline underline-offset-4">
          AI access
        </Link>
        .
      </p>
      <BillingSetup
        ready={ready}
        mode={info.mode}
        keyPresent={info.keyPresent}
        savedAt={typeof info.saved?.at === "string" ? info.saved.at : null}
        plans={SQUALL_PLANS.map((p) => ({ name: p.name, people: p.people, price: formatMoney(p.cents) }))}
      />
      <SharedEmail connected={Boolean(email)} from={email?.from ?? null} fromEnv={Boolean(process.env.RESEND_API_KEY)} domains={domains} gmail={gmailAccount()?.user ?? null} />
      <EmailProblems canSend={Boolean(email)} on={Boolean(hook)} replies={Boolean(replies)} />
      <EmailReplies canSend={Boolean(email)} state={replies && { domain: replies.domain, test: `check-${replies.check}@${replies.domain}`, on: Boolean(replies.checkedAt) }} />
    </div>
  );
}
