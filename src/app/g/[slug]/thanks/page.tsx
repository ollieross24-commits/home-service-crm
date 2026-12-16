import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getGiftByToken } from "@/server/domain/gift-certificates/online";

export const metadata: Metadata = { title: "Thank you" };

/** Where Stripe sends the buyer back to. The certificate page shows the result, including while the payment is still being confirmed. */
export default async function GiftThanks({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ c?: string; embed?: string }> }) {
  await params;
  const sp = await searchParams;
  const g = sp.c ? await getGiftByToken(sp.c) : null;
  redirect(g ? `/g/c/${sp.c}?thanks=1${sp.embed === "1" ? "&embed=1" : ""}` : "/");
}
