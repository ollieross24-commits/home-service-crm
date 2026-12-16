import { requireActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getGiftCertificate } from "@/server/domain/gift-certificates";
import { loadOrg, renderCertificatePdf } from "@/server/domain/gift-certificates/view";

/** The certificate as a PDF, for staff to download or send to a print shop. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  if (!can(actor, "invoices.view") && !can(actor, "payments.collect")) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const d = await getGiftCertificate(actor, id).catch(() => null);
  const org = await loadOrg(actor.organizationId);
  if (!d || !org) return new Response("Not found", { status: 404 });
  const pdf = await renderCertificatePdf(org, d.cert);
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="gift-certificate-${d.cert.code}.pdf"`, "cache-control": "private, no-store" } });
}
