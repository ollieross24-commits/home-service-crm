import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships } from "@/server/db/schema";

/** A team member's profile photo. Public on purpose: customers see it on their job page. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [m] = await systemDb().select({ data: memberships.photoData, type: memberships.photoType }).from(memberships).where(eq(memberships.id, id));
  if (!m?.data || !m.type) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m.data, "base64"), {
    headers: { "content-type": m.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
