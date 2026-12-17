import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { Download } from "lucide-react";
import { resolveGiftSettings } from "@/lib/gift-certificates";
import { inkOn } from "@/lib/referral-cards";
import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { getCardByToken } from "@/server/domain/referrals/cards";
import { cardAmount } from "@/server/domain/referrals/cards-pdf";
import { ensureReferralCode, referralUrl } from "@/server/domain/referrals";

export const metadata: Metadata = { title: "Your referral card", robots: { index: false } };

/** One referral card by its private link: something a customer can show or send to a friend, or print. */
export default async function ReferralCardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const g = await getCardByToken(token);
  if (!g) notFound();
  const { card, org } = g;
  const color = resolveGiftSettings(org.settings.giftCertificates, org.name).color;
  const code = await ensureReferralCode(card.ownerCustomerId);
  const link = code ? referralUrl(code) : null;
  const qr = link ? await QRCode.toDataURL(link, { margin: 1, width: 240, errorCorrectionLevel: "M" }) : null;
  const amount = cardAmount(card.amountCents, card.currency);
  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <header className="text-center">
        <h1 className="text-2xl font-semibold">{org.name}</h1>
      </header>
      {card.status !== "active" ? (
        <Alert tone={card.status === "used" ? "info" : "warning"} title={card.status === "used" ? "This card has been used" : "This card was cancelled"}>
          {card.status === "used" ? "Each card can only be used once." : `Please contact ${org.name} if you think that's a mistake.`}
        </Alert>
      ) : (
        <>
          <div className="relative overflow-hidden rounded-2xl p-5 shadow-md" style={{ background: color, color: inkOn(color) }}>
            <p className="text-[13px] font-semibold opacity-90">{org.name}</p>
            <p className="mt-3 text-[56px] font-extrabold leading-none tracking-tight">
              {amount} <span className="text-[24px] font-bold opacity-90">OFF</span>
            </p>
            <p className="mt-1 text-[15px] opacity-95">your first visit</p>
            <div className="mt-5 flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-wide opacity-80">Card ID</p>
                <p className="font-mono text-[19px] font-bold">{card.code}</p>
              </div>
              {qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt="QR code that opens the booking form" width={84} height={84} className="rounded-lg bg-white p-1.5" />
              )}
            </div>
          </div>
          <section className="space-y-2 rounded-xl border border-border bg-surface p-4 text-[14px]">
            <p className="font-semibold">How it works</p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Ask for a quote or book your first visit with {org.name}.</li>
              <li>Tell them the card ID above when you book.</li>
              <li>{amount} comes off your first bill. One use per card, for new customers.</li>
            </ol>
          </section>
          <p className="text-center text-[12.5px] text-muted-foreground">
            By using this card you agree to its{" "}
            <Link href={`/rc/${token}/terms`} className="underline underline-offset-2">
              terms and privacy notice
            </Link>
            .
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {link && (
              <Link href={link} className={buttonVariants({})}>
                Get a quote
              </Link>
            )}
            <a href={`/rc/${token}/pdf`} className={buttonVariants({ variant: "secondary" })}>
              <Download /> Print
            </a>
          </div>
        </>
      )}
      {card.status !== "active" && (
        <p className="text-center text-[12.5px] text-muted-foreground">
          <Link href={`/rc/${token}/terms`} className="underline underline-offset-2">
            Terms and privacy notice
          </Link>
        </p>
      )}
    </div>
  );
}
