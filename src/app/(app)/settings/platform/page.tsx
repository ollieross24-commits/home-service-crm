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
        title="AI drafts for you"
        description="Ask Squall, drafts, the projection and the training page in every business you open. Only your sign-in can use it. Teammates and other accounts don't see it."
        canManage
        connected={await personalAiReady(actor)}
        connect={connectMyAiAction}
        disconnect={disconnectMyAiAction}
      />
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
