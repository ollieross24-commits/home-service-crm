import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { count, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { can, canAny } from "@/server/domain/_core/actor";
import { ALL_NAV_ITEMS } from "@/components/shell/nav";
import { query } from "@/server/domain/_core/command";
import { invitations, memberships, organizations, taxRates } from "@/server/db/schema";
import { emailProviderStatus } from "@/server/integrations/email";
import { formatInTz, greeting } from "@/lib/dates";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const actor = await requireActor();
  if (!can(actor, "dashboard.view")) {
    // People without the dashboard (e.g. technicians) land on the first page they can use.
    const home = ALL_NAV_ITEMS.find((i) => i.key !== "dashboard" && canAny(actor, i.anyOf));
    redirect(home?.href ?? "/account");
  }
  const firstName = actor.userName.split(" ")[0];

  const setup = await query(actor, null, async (tx) => {
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const [{ members }] = await tx.select({ members: count() }).from(memberships).where(eq(memberships.organizationId, actor.organizationId));
    const [{ invites }] = await tx.select({ invites: count() }).from(invitations).where(eq(invitations.organizationId, actor.organizationId));
    const [{ taxes }] = await tx.select({ taxes: count() }).from(taxRates).where(eq(taxRates.organizationId, actor.organizationId));
    return { org, members, invites, taxes };
  });

  const steps = [
    { label: "Company details", done: Boolean(setup.org.phone && setup.org.addressLine1 && setup.org.email), href: "/settings" },
    { label: "Logo & branding", done: Boolean(setup.org.logoUrl), href: "/settings" },
    { label: "Tax rates", done: setup.taxes > 0, href: "/settings/taxes" },
    { label: "Business hours & holidays", done: true, href: "/settings/hours" },
    { label: "Invite your team", done: setup.members > 1 || setup.invites > 0, href: "/team?invite=1" },
    { label: "Connect email sending", done: emailProviderStatus().connected, href: "/settings/integrations" },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] text-muted-foreground">{formatInTz(new Date(), actor.timezone, "EEEE, MMMM d, yyyy")}</p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight">
          {greeting(actor.timezone)}, {firstName}
        </h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Get set up" description="Finish these so the rest of the app works the way your business does." actions={<Badge tone="primary">{doneCount}/{steps.length} done</Badge>} />
          <CardBody className="p-0">
            <div className="h-1.5 w-full bg-surface-2">
              <div className="h-1.5 bg-primary transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
            </div>
            <ul className="divide-y divide-border">
              {steps.map((s) => (
                <li key={s.label}>
                  <Link href={s.href} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2/60">
                    {s.done ? <CheckCircle2 className="size-[18px] text-success" /> : <Circle className="size-[18px] text-subtle-foreground" />}
                    <span className={cn("flex-1 text-[13.5px]", s.done && "text-muted-foreground line-through decoration-border-strong")}>{s.label}</span>
                    {!s.done && <span className="text-[12.5px] text-primary">Set up →</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Business metrics" />
          <CardBody>
            <p className="text-[13.5px] text-muted-foreground">
              Revenue, jobs, crew availability and cash flow appear here once customers, jobs and invoices are being recorded. Nothing is shown until there&apos;s real data behind it.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
