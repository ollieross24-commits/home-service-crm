import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getQuoteForm } from "@/server/domain/quote-form";
import { QuoteForm } from "./quote-form";

// Speed-to-lead and missed-call texts wait out their delay inside this request (Next `after`), so the function must be allowed to live that long.
export const maxDuration = 300;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const f = await getQuoteForm((await params).slug);
  return { title: f ? `Request a quote · ${f.org.name}` : "Request a quote" };
}

export default async function QuotePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ src?: string; embed?: string; t?: string; ref?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const f = await getQuoteForm(slug);
  if (!f) notFound();
  return <QuoteForm slug={slug} org={f.org} services={f.services} src={sp.src === "qr" ? "qr" : "website"} embed={sp.embed === "1"} tracking={sp.t && /^[a-z0-9]{4,16}$/.test(sp.t) ? sp.t : null} referral={sp.ref && /^[A-HJKMNP-Z2-9]{10}$/.test(sp.ref) ? sp.ref : null} />;
}
