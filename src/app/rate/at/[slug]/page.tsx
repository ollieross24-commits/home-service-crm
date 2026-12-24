import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRatingShop } from "@/server/domain/reviews";
import { publicRatingOrg } from "../../org";
import { RateView } from "../../rate-view";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const org = await getRatingShop((await params).slug);
  return { title: org ? `Rate ${org.name}` : "Rate your visit" };
}

/** The shared link and QR code: anyone can rate, with or without a name. */
export default async function RateAtPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const org = await getRatingShop(slug);
  if (!org) notFound();
  return <RateView slug={slug} org={publicRatingOrg(org)} initial={{ rating: null, noted: false }} />;
}
