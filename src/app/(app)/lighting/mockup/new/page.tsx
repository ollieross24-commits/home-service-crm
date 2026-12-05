import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { getCustomerProfile } from "@/server/domain/customers";
import { getLead } from "@/server/domain/leads";
import { PageHeader } from "@/components/ui/misc";
import { NewMockupForm } from "./new-mockup-form";

export const metadata: Metadata = { title: "New lights mockup" };

export default async function NewMockupPage({ searchParams }: { searchParams: Promise<{ customer?: string; lead?: string }> }) {
  const actor = await requirePagePermission("estimates.create");
  const sp = await searchParams;
  let owner: { kind: "customer" | "lead"; id: string; name: string; label: string } | null = null;
  if (sp.customer) {
    const p = await getCustomerProfile(actor, sp.customer).catch(() => null);
    if (p && "customer" in p && p.customer) {
      const a = p.addresses?.find((x) => x.isPrimary) ?? p.addresses?.[0];
      owner = { kind: "customer", id: p.customer.id, name: p.customer.displayName, label: a ? [a.line1, a.city].filter(Boolean).join(", ") : p.customer.displayName };
    }
  } else if (sp.lead) {
    const l = await getLead(actor, sp.lead).catch(() => null);
    if (l) owner = { kind: "lead", id: l.lead.id, name: l.lead.displayName, label: l.lead.displayName };
  }
  return (
    <>
      <PageHeader title="New lights mockup" description="Show the customer their own house lit up before they say yes." />
      <NewMockupForm owner={owner} />
    </>
  );
}
