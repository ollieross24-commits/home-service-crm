import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { getGiftCertificate } from "@/server/domain/gift-certificates";
import { certificateView, loadOrg } from "@/server/domain/gift-certificates/view";
import { CertificatePrintSheet } from "@/components/gift-certificates/print-sheet";

export const metadata = { title: "Gift certificate", robots: { index: false } };

export default async function PrintGiftCertificate({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission(["invoices.view", "payments.collect"]);
  const { id } = await params;
  const d = await getGiftCertificate(actor, id).catch(() => null);
  const org = await loadOrg(actor.organizationId);
  if (!d || !org) notFound();
  return <CertificatePrintSheet view={await certificateView(org, d.cert)} />;
}
