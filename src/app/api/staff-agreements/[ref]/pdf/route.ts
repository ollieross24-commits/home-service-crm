import { getStaffAgreement, buildStaffAgreementPdf, getPublicStaffAgreement } from "@/server/domain/staff-agreements";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

/** The signed agreement as a PDF. The signer's link works with the public token; the team uses the agreement's id. */
export async function GET(_: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  let id: string | null = null;
  if (/^[0-9a-f-]{36}$/i.test(ref)) {
    const actor = await getActor();
    if (!actor) return new Response("Not found", { status: 404 });
    const row = await getStaffAgreement(actor, ref);
    if (!row || (row.agreement.userId !== actor.userId && !can(actor, "team.manage"))) return new Response("Not found", { status: 404 });
    id = row.agreement.id;
  } else {
    if (!(await rateLimit(`staff-pdf:${(await clientIp()) ?? "unknown"}`, 20, 60))) return new Response("Too many requests", { status: 429 });
    id = (await getPublicStaffAgreement(ref))?.agreement.id ?? null;
  }
  if (!id) return new Response("Not found", { status: 404 });
  const pdf = await buildStaffAgreementPdf(id);
  if (!pdf) return new Response("Not signed yet", { status: 404 });
  return new Response(Buffer.from(pdf.bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${pdf.filename}"`,
      "cache-control": "private, no-store",
    },
  });
}
