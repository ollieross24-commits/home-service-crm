import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listProducts } from "@/server/domain/vending";
import { PageHeader } from "@/components/ui/misc";
import { centsToInput } from "@/lib/money";
import { ProductsView } from "./products-view";

export const metadata: Metadata = { title: "Products & stock" };

export default async function ProductsPage() {
  const actor = await requirePagePermission("vending.view");
  const rows = await listProducts(actor, true);
  return (
    <>
      <PageHeader title="Products & stock" description="What you sell, what it costs you, and how much is in the warehouse vs. in machines. Loading a machine takes stock out automatically." />
      <ProductsView
        canManage={can(actor, "vending.manage")}
        rows={rows.map(({ p, onHand, inMachines }) => ({ id: p.id, name: p.name, sku: p.sku, category: p.category, unitCost: centsToInput(p.unitCostCents), price: centsToInput(p.defaultPriceCents), unitCostCents: p.unitCostCents, priceCents: p.defaultPriceCents, caseSize: p.caseSize, reorderPoint: p.reorderPoint, active: p.active, onHand, inMachines }))}
      />
    </>
  );
}
