import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getGiftShop } from "@/server/domain/gift-certificates/online";
import { certificateView } from "@/server/domain/gift-certificates/view";
import { loadOrg } from "@/server/domain/gift-certificates/view";
import { BuyForm } from "./buy-form";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const s = await getGiftShop((await params).slug);
  return { title: s ? `Gift certificates · ${s.org.name}` : "Gift certificates" };
}

export default async function BuyGiftPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ embed?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const shop = await getGiftShop(slug);
  if (!shop) notFound();
  const org = await loadOrg(shop.org.id);
  const preview = org ? await certificateView(org, { code: `${shop.settings.prefix}-XXXX-XXXX`, valueCents: null, usedCents: 0, currency: org.currency, issuedOn: null, toName: "", fromName: "", showNames: false, message: "", status: "active" }) : null;
  return <BuyForm slug={slug} org={shop.org} open={shop.open} cfg={shop.settings.online} embed={sp.embed === "1"} preview={preview} />;
}
