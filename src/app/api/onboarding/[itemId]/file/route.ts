import { getActor } from "@/server/auth/context";
import { readOnboardingFile } from "@/server/domain/team/onboarding-files";

/** The business's agreement PDF, as uploaded, for any member to read before signing. */
export async function GET(_: Request, { params }: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await params;
  const actor = await getActor();
  if (!actor || !/^[0-9a-f-]{36}$/i.test(itemId)) return new Response("Not found", { status: 404 });
  const f = await readOnboardingFile(actor, itemId);
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(f.bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.name.replace(/"/g, "")}"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}
