import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listTaxRates } from "@/server/domain/organizations";
import { TaxRates } from "./tax-rates";

export const metadata: Metadata = { title: "Tax rates" };

export default async function TaxesPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const rates = await listTaxRates(actor);
  return <TaxRates rates={rates.map((r) => ({ id: r.id, name: r.name, rateBps: r.rateBps, isDefault: r.isDefault, active: r.active }))} canEdit={can(actor, "settings.manage")} />;
}
