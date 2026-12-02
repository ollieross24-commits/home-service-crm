import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";

/** A business's uploaded logo. Public on purpose: it appears on quote forms, invoices and customer emails. */
export async function GET(_req: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) return new Response("Not found", { status: 404 });
  const [o] = await systemDb().select({ data: organizations.logoData, type: organizations.logoType }).from(organizations).where(eq(organizations.id, orgId));
  if (!o?.data || !o.type) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(o.data, "base64"), {
    headers: { "content-type": o.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
