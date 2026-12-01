import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listCategories, listServices } from "@/server/domain/pricebook";
import { listTaxRates } from "@/server/domain/organizations";
import { PriceBook } from "./price-book";

export const metadata: Metadata = { title: "Price book" };

export default async function PriceBookPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const [services, categories] = await Promise.all([listServices(actor, { includeInactive: true }), listCategories(actor)]);
  return (
    <PriceBook
      canEdit={can(actor, "settings.manage")}
      services={services}
      categories={categories.map((c) => ({ id: c.id, name: c.name }))}
    />
  );
}
