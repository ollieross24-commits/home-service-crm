import { resolveGiftSettings } from "@/lib/gift-certificates";
import { cardPublicUrl, getCardByToken } from "@/server/domain/referrals/cards";
import { referralCardsPdf } from "@/server/domain/referrals/cards-pdf";
import { ensureReferralCode, referralUrl } from "@/server/domain/referrals";

/** The printable copy of one card, for whoever holds its private link. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const g = await getCardByToken(token);
  if (!g || g.card.status !== "active") return new Response("Not found", { status: 404 });
  const code = await ensureReferralCode(g.card.ownerCustomerId);
  const pdf = await referralCardsPdf({
    businessName: g.org.name,
    color: resolveGiftSettings(g.org.settings.giftCertificates, g.org.name).color,
    qrUrl: code ? referralUrl(code) : "https://example.com",
    cards: [{ code: g.card.code, amountCents: g.card.amountCents, currency: g.card.currency, slot: g.card.slot, of: g.cfg.perHouse, termsUrl: `${cardPublicUrl(token)}/terms` }],
  });
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="referral-card-${g.card.code}.pdf"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
