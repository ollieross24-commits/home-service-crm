import { getStaffAgreement, getPublicStaffAgreement, readStaffAgreementFile } from "@/server/domain/staff-agreements";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

/** The business's own uploaded PDF, as uploaded, to read before signing. The signer's link works with the public token; the team uses the id. */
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
    if (!(await rateLimit(`staff-file:${(await clientIp()) ?? "unknown"}`, 40, 60))) return new Response("Too many requests", { status: 429 });
    id = (await getPublicStaffAgreement(ref))?.agreement.id ?? null;
  }
  if (!id) return new Response("Not found", { status: 404 });
  const f = await readStaffAgreementFile(id);
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(f.bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.name.replace(/"/g, "")}"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}
