import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listTemplates } from "@/server/domain/plans";
import { Templates } from "./templates";
import { AGREEMENT_LEGAL_NOTE } from "@/server/domain/plans/agreement-library";
import { getOrganization } from "@/server/domain/organizations";

export const metadata: Metadata = { title: "Agreement templates" };

export default async function AgreementsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const t = await listTemplates(actor);
  const org = await getOrganization(actor);
  const note = AGREEMENT_LEGAL_NOTE[org.country === "US" ? "US" : "CA"];
  return <Templates legalNote={note} canEdit={can(actor, "settings.manage")} templates={t.map((x) => ({ id: x.id, name: x.name, body: x.body, version: x.version, isDefault: x.isDefault }))} />;
}
