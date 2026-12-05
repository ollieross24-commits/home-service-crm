import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getLightingPrices } from "@/server/domain/lighting";
import { PageHeader } from "@/components/ui/misc";
import { PricesForm } from "./prices-form";

export const metadata: Metadata = { title: "Lighting prices" };

export default async function LightingPricesPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  return (
    <>
      <PageHeader title="Lighting prices" description="Price per foot for each kind of run. Map measurements and quotes use these." />
      <PricesForm prices={await getLightingPrices(actor)} canEdit={can(actor, "settings.manage")} />
    </>
  );
}
