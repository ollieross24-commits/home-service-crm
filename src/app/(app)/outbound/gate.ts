import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { agencyEnabled } from "@/server/domain/outbound";

/** Every outbound page opens through this: the permission, then the business check. Anyone else gets a 404. */
export async function requireOutboundPage(perm: "leads.view" | "leads.edit") {
  const actor = await requirePagePermission(perm);
  if (!(await agencyEnabled(actor))) notFound();
  return actor;
}
