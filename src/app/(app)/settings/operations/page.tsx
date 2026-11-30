import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getOrganization } from "@/server/domain/organizations";
import { OperationsForm } from "./operations-form";

export const metadata: Metadata = { title: "Scheduling & billing settings" };

export default async function OperationsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  return <OperationsForm settings={org.settings} canEdit={can(actor, "settings.manage")} />;
}
