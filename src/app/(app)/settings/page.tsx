import type { Metadata } from "next";
import { getOrganization } from "@/server/domain/organizations";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { CompanyForm } from "./company-form";
import { IndustriesForm } from "./industries-form";
import { DeleteBusiness } from "./delete-business";

export const metadata: Metadata = { title: "Company settings" };

export default async function CompanySettingsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  return (
    <div className="space-y-5">
      <CompanyForm org={org} canEdit={can(actor, "settings.manage")} />
      <IndustriesForm current={org.industries} name={org.name} canAdd={actor.roleKey === "owner"} />
      {actor.roleKey === "owner" && <DeleteBusiness name={org.name} platformOwner={org.billingStatus === "exempt"} />}
    </div>
  );
}
