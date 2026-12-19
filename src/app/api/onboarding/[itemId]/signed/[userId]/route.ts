import { getActor } from "@/server/auth/context";
import { buildOnboardingSignedPdf } from "@/server/domain/team/onboarding-files";

/** A signed agreement as a PDF. The person who signed it, or someone who manages the team. */
export async function GET(_: Request, { params }: { params: Promise<{ itemId: string; userId: string }> }) {
  const { itemId, userId } = await params;
  const actor = await getActor();
  if (!actor || !/^[0-9a-f-]{36}$/i.test(itemId)) return new Response("Not found", { status: 404 });
  try {
    const pdf = await buildOnboardingSignedPdf(actor, itemId, userId);
    return new Response(Buffer.from(pdf.bytes), {
      headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${pdf.filename}"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
