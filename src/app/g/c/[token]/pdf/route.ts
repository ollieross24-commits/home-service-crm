import { getGiftByToken } from "@/server/domain/gift-certificates/online";
import { renderCertificatePdf } from "@/server/domain/gift-certificates/view";

/** The buyer's printable PDF. The private token in the link is the only credential. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const g = await getGiftByToken(token);
  if (!g || g.cert.status === "pending_payment" || g.cert.status === "draft" || g.cert.status === "void") return new Response("Not found", { status: 404 });
  const pdf = await renderCertificatePdf(g.org, g.cert);
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="gift-certificate-${g.cert.code}.pdf"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
