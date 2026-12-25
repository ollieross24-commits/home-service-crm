import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { CantPay, PriceLine } from "@/components/booking-price";
import { BookingFlow } from "@/app/b/[slug]/booking-flow";
import { MetaPixel } from "@/app/f/[publicId]/meta-pixel";
import { PageView } from "@/components/landing/page-view";
import { publicBookingPage } from "@/server/domain/outbound/bookings";
import { onPhone, sourceOf } from "@/lib/page-numbers";
import { countView, publicPage } from "@/server/domain/outbound/pages";
import { ownAddress } from "@/server/own-address";
import { clientIp } from "@/server/security/rate-limit";
import { ROBOT, isVisit } from "@/server/visits";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
/** One read for the title and the page, so both come from the same version. */
const load = cache(async (slug: string) => {
  const h = await headers();
  const agent = h.get("user-agent") ?? "bot";
  return publicPage(slug, ROBOT.test(agent) ? null : `${await clientIp()}|${agent}`);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await load((await params).slug);
  if (!p) return { title: "Page not found", robots: { index: false } };
  const hero = p.blocks.find((b) => b.type === "hero");
  const title = (hero?.type === "hero" && hero.heading) || p.name;
  const description = p.description ?? (hero?.type === "hero" ? hero.sub : undefined);
  const image = hero?.type === "hero" && hero.image ? `/api/page-image/${hero.image}` : undefined;
  const own = await ownAddress(p.org.id);
  // The same page opens on Squall's address too. Search engines are sent to the agency's own.
  const alternates = own ? { canonical: `${own}/${(await params).slug}` } : undefined;
  return { title: { absolute: `${title} | ${p.org.name}` }, description, alternates, robots: { index: p.listed, follow: p.listed }, openGraph: { title, description, siteName: p.org.name, type: "website", images: image ? [image] : undefined } };
}

// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default async function LandingPage({ params, searchParams }: Props) {
  const p = await load((await params).slug);
  if (!p) notFound();
  const h = await headers();
  if (isVisit(h)) {
    const search = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    const seen = { source: sourceOf(search, h.get("referer"), h.get("host") ?? ""), phone: onPhone(h.get("user-agent")) };
    after(() => countView(p.id, p.org.id, p.org.timezone, p.test, seen).catch((e) => console.error(e)));
  }
  const books = Object.fromEntries(await Promise.all(Object.entries(p.books).map(async ([id, slug]) => [id, await publicBookingPage(slug)] as const)));
  return (
    <div className="min-h-dvh [&>div]:min-h-dvh">
      <PageView
        page={p}
        booking={(id) => {
          const f = books[id];
          if (f?.price && !f.price.open) return <CantPay org={f.org} />;
          return f ? (
            <>
              <PriceLine price={f.price} className="mb-5" />
              <BookingFlow type={f.type} price={f.price} orgName={f.org.name} orgTimezone={f.org.timezone} known={null} prospect={null} />
            </>
          ) : <p className="text-[16px] text-muted-foreground">Booking is closed right now. {p.org.phone ? "Call us instead." : ""}</p>;
        }}
      />
      {p.pixelId && <MetaPixel id={p.pixelId} />}
    </div>
  );
}
