import type { Metadata } from "next";
import { getOrganization } from "@/server/domain/organizations";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { CompanyForm } from "./company-form";
import { IndustriesForm } from "./industries-form";

export const metadata: Metadata = { title: "Company settings" };

export default async function CompanySettingsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  return (
    <div className="space-y-5">
      <CompanyForm org={org} canEdit={can(actor, "settings.manage")} />
      <IndustriesForm current={org.industries} canEdit={can(actor, "settings.manage")} canAdd={actor.roleKey === "owner"} />
    </div>
  );
}
