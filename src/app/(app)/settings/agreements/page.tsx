import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listTemplates } from "@/server/domain/plans";
import { Templates } from "./templates";

export const metadata: Metadata = { title: "Agreement templates" };

export default async function AgreementsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const t = await listTemplates(actor);
  return <Templates canEdit={can(actor, "settings.manage")} templates={t.map((x) => ({ id: x.id, name: x.name, body: x.body, version: x.version, isDefault: x.isDefault }))} />;
}
