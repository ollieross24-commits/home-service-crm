import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { requireActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { resolveGiftSettings } from "@/lib/gift-certificates";
import { cardPublicUrl, cardsForCustomer } from "@/server/domain/referrals/cards";
import { referralCardsPdf } from "@/server/domain/referrals/cards-pdf";
import { ensureReferralCode, referralUrl } from "@/server/domain/referrals";
import { query } from "@/server/domain/_core/command";

/** A printable sheet of one house's unused referral cards. Staff only. */
export async function GET(_req: Request, { params }: { params: Promise<{ customerId: string }> }) {
  const { customerId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) return new Response("Not found", { status: 404 });
  const actor = await requireActor();
  if (!can(actor, "customers.view")) return new Response("Not allowed", { status: 403 });
  const data = await query(actor, "customers.view", (tx) => cardsForCustomer(tx, actor.organizationId, customerId));
  const cards = data.rows.filter((c) => c.status === "active");
  if (!data.enabled || !cards.length) return new Response("Not found", { status: 404 });
  const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const code = await ensureReferralCode(customerId);
  const pdf = await referralCardsPdf({
    businessName: org.name,
    color: resolveGiftSettings(org.settings.giftCertificates, org.name).color,
    qrUrl: code ? referralUrl(code) : `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/`,
    cards: cards.map((c) => ({ code: c.code, amountCents: c.amountCents, currency: c.currency, slot: c.slot, of: data.rows.length, termsUrl: `${cardPublicUrl(c.token)}/terms` })),
  });
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="referral-cards.pdf"`, "cache-control": "private, no-store" } });
}
