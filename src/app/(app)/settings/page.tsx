import type { Metadata } from "next";
import { getOrganization, listMyBusinesses } from "@/server/domain/organizations";
import { ArchiveBusiness } from "./archive-business";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { CompanyForm } from "./company-form";
import { IndustriesForm } from "./industries-form";
import { DeleteBusiness } from "./delete-business";

export const metadata: Metadata = { title: "Company settings" };

export default async function CompanySettingsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  const owned = actor.roleKey === "owner" ? (await listMyBusinesses(actor.userId!)).filter((b) => b.roleKey === "owner").length : 0;
  return (
    <div className="space-y-5">
      <CompanyForm org={org} canEdit={can(actor, "settings.manage")} />
      <IndustriesForm current={org.industries} canEdit={can(actor, "settings.manage")} canAdd={actor.roleKey === "owner"} />
      {owned > 1 && <ArchiveBusiness name={org.name} extra={org.billingStatus === "addon"} />}
      {actor.roleKey === "owner" && <DeleteBusiness name={org.name} platformOwner={org.billingStatus === "exempt"} />}
    </div>
  );
}
