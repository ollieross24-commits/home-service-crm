import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getDetailingPricing } from "@/server/domain/detailing";
import { PageHeader } from "@/components/ui/misc";
import { DetailingPricesForm } from "./prices-form";

export const metadata: Metadata = { title: "Prices by vehicle size" };

export default async function DetailingPricingPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const { prices, services } = await getDetailingPricing(actor);
  return (
    <>
      <PageHeader title="Prices by vehicle size" description="Bigger vehicles take longer. Set a price for each size, or leave a size blank to step up from the car price." />
      <DetailingPricesForm prices={prices} services={services} canEdit={can(actor, "settings.manage")} />
    </>
  );
}
