import type { Metadata } from "next";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getCustomerProfile } from "@/server/domain/customers";
import { getDetailingPricing, listVehicles } from "@/server/domain/detailing";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { Vehicles } from "./vehicles";

export const metadata: Metadata = { title: "Vehicles" };

export default async function DetailingPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const actor = await requirePagePermission("customers.view");
  const sp = await searchParams;
  const [rows, pricing, profile] = await Promise.all([
    listVehicles(actor),
    getDetailingPricing(actor),
    sp.customer ? getCustomerProfile(actor, sp.customer).catch(() => null) : null,
  ]);
  const customer = profile && "customer" in profile && profile.customer ? { id: profile.customer.id, name: profile.customer.displayName } : null;
  return (
    <>
      <PageHeader
        title="Vehicles"
        description="Customers' vehicles and their size. Quotes use the price for the vehicle's size."
        actions={
          can(actor, "settings.view") && (
            <Button asChild variant="secondary">
              <Link href="/detailing/pricing">
                <Settings2 /> Prices by size
              </Link>
            </Button>
          )
        }
      />
      <Vehicles
        rows={rows.map((r) => ({ ...r.vehicle, customerName: r.customerName, createdAt: undefined, updatedAt: undefined, deletedAt: undefined }))}
        prices={pricing.prices}
        services={pricing.services}
        startCustomer={customer}
        canEdit={can(actor, "customers.edit")}
        canQuote={can(actor, "estimates.create")}
      />
    </>
  );
}
