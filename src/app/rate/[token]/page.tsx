import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRating, wordsName } from "@/server/domain/reviews";
import { publicRatingOrg } from "../org";
import { RateView } from "../rate-view";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const r = await getRating((await params).token);
  return { title: r ? `Rate ${r.org.name}` : "Rate your visit" };
}

export default async function RatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await getRating(token);
  if (!r) notFound();
  return <RateView token={token} org={publicRatingOrg(r.org)} firstName={r.firstName} stranger={r.r.source === "link"} initial={{ rating: r.r.rating, noted: !!r.r.comment || !!r.r.handledAt, words: r.r.quote ? { quote: r.r.quote, name: r.r.quoteName ?? "" } : null, name: wordsName(r) }} />;
}
