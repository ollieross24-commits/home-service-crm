import type { Metadata } from "next";
import { getOrganization } from "@/server/domain/organizations";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { CompanyForm } from "./company-form";

export const metadata: Metadata = { title: "Company settings" };

export default async function CompanySettingsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  return <CompanyForm org={org} canEdit={can(actor, "settings.manage")} />;
}
