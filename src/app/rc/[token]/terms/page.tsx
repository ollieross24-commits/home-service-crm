import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { referralCardTerms } from "@/lib/referral-card-terms";
import { getCardByToken } from "@/server/domain/referrals/cards";
import { cardAmount } from "@/server/domain/referrals/cards-pdf";

export const metadata: Metadata = { title: "Referral card terms and privacy", robots: { index: false } };

/** The terms and privacy notice for referral cards, worded from the business's own settings. Reached from the card and its print. */
export default async function ReferralCardTermsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const g = await getCardByToken(token);
  if (!g) notFound();
  const { card, org, cfg } = g;
  const t = referralCardTerms({
    business: org.name,
    amount: cardAmount(card.amountCents, card.currency),
    perHouse: cfg.perHouse,
    neededBeforeOwn: cfg.neededBeforeOwn,
    extraTerms: cfg.extraTerms,
    contact: { email: org.email, phone: org.phone, website: org.website },
  });
  const Section = ({ id, heading, items }: { id: string; heading: string; items: { title: string; body: string[] }[] }) => (
    <section id={id} className="space-y-4">
      <h2 className="text-xl font-semibold">{heading}</h2>
      {items.map((s) => (
        <div key={s.title} className="space-y-1.5">
          <h3 className="text-[15px] font-semibold">{s.title}</h3>
          {s.body.map((p, i) => (
            <p key={i} className="text-[14.5px] leading-relaxed text-muted-foreground">
              {p}
            </p>
          ))}
        </div>
      ))}
    </section>
  );
  return (
    <div className="mx-auto w-full max-w-prose space-y-8">
      <header className="space-y-1">
        <Link href={`/rc/${token}`} className="text-[13px] text-primary hover:underline">
          Back to your card
        </Link>
        <h1 className="text-2xl font-semibold">{org.name} referral cards</h1>
        <p className="text-[14px] text-muted-foreground">
          Terms and privacy notice. Jump to <a href="#privacy" className="text-primary hover:underline">privacy</a>.
        </p>
      </header>
      <Section id="terms" heading="Terms" items={t.terms} />
      <Section id="privacy" heading="Privacy" items={t.privacy} />
    </div>
  );
}
