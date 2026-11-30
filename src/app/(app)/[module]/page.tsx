import { notFound } from "next/navigation";
import { Construction } from "lucide-react";
import { requireActor } from "@/server/auth/context";
import { canAny } from "@/server/domain/_core/actor";
import { ALL_NAV_ITEMS, LIVE_MODULES } from "@/components/shell/nav";
import { NAV_ICONS } from "@/components/shell/icons";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";

// Honest status page for modules on the roadmap that haven't shipped yet.
export default async function PlannedModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  const item = ALL_NAV_ITEMS.find((i) => i.href === `/${module}`);
  if (!item || LIVE_MODULES.has(item.key)) notFound();
  const actor = await requireActor();
  if (!canAny(actor, item.anyOf)) notFound();
  const Icon = NAV_ICONS[item.icon] ?? Construction;
  return (
    <>
      <PageHeader title={item.label} />
      <Card className="flex flex-col items-center px-6 py-16 text-center">
        <div className="mb-4 rounded-full bg-primary-soft p-4 text-primary">
          <Icon className="size-6" />
        </div>
        <Badge tone="info">Planned · Phase {item.phase}</Badge>
        <h2 className="mt-3 text-[16px] font-semibold">{item.label} isn&apos;t built yet</h2>
        <p className="mt-1.5 max-w-md text-[13.5px] text-muted-foreground">{item.description}</p>
        <p className="mt-4 max-w-md text-[12.5px] text-subtle-foreground">
          Nothing on this page is live yet. It will appear here once it&apos;s built and tested.
        </p>
      </Card>
    </>
  );
}
