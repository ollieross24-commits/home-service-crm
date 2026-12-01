import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getOrganization } from "@/server/domain/organizations";
import { TaxToggle } from "./tax-toggle";

export const metadata: Metadata = { title: "Tax" };

export default async function TaxPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  return <TaxToggle on={org.settings.chargeTax !== false} canEdit={can(actor, "settings.manage")} />;
}
