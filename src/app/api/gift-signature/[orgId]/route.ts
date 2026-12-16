import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";

/** The owner's signature shown on gift certificates. Public on purpose: it is printed on every certificate. */
export async function GET(_req: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) return new Response("Not found", { status: 404 });
  const [o] = await systemDb().select({ data: organizations.giftSignatureData, type: organizations.giftSignatureType }).from(organizations).where(eq(organizations.id, orgId));
  if (!o?.data || !o.type) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(o.data, "base64"), { headers: { "content-type": o.type, "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" } });
}
