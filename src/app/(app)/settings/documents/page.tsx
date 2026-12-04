import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getOrganization } from "@/server/domain/organizations";
import { DocumentDesigner } from "./designer";

export const metadata: Metadata = { title: "Invoices & estimates" };

export default async function DocumentSettingsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const org = await getOrganization(actor);
  return (
    <DocumentDesigner
      initial={org.settings.documents ?? {}}
      brandColor={org.branding?.primaryColor ?? null}
      generalTerms={org.settings.confirmationTerms ?? ""}
      org={{ name: org.name, phone: org.phone, email: org.email, website: org.website, logoUrl: org.logoUrl, taxNumber: org.taxNumber, addressLine1: org.addressLine1, city: org.city, province: org.province, postalCode: org.postalCode }}
      paymentInstructions={org.settings.paymentInstructions ?? null}
      canEdit={can(actor, "settings.manage")}
    />
  );
}
