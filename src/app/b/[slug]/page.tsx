import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { MEET_HOW, type MeetHow } from "@/lib/booking-slots";
import { CantPay, PriceLine } from "@/components/booking-price";
import { publicBookingPage, publicPlaces } from "@/server/domain/outbound/bookings";
import { BookingFlow } from "./booking-flow";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ p?: string; at?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = await publicBookingPage((await params).slug);
  return { title: f ? `${f.type.name} with ${f.org.name}` : "Booking", robots: { index: false } };
}

export default async function BookingPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { p, at } = await searchParams;
  const f = await publicBookingPage(slug, p);
  if (!f) notFound();
  // A link to one time, from the waitlist email. Somebody else can have it by now.
  const when = typeof at === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(at) ? new Date(at) : null;
  const asked = when && !Number.isNaN(when.getTime()) ? ((await publicPlaces(slug, when.toISOString(), new Date(when.getTime() + 60_000).toISOString())).find((x) => x.at === when.toISOString()) ?? "gone") : null;
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-5 py-8 sm:py-14">
      <header className="mb-8">
        <div className="mb-5 flex items-center gap-3">
          {f.org.logoUrl && <Image src={f.org.logoUrl} alt="" width={36} height={36} unoptimized className="size-9 rounded-md object-contain" />}
          <p className="text-[15px] font-medium">{f.org.name}</p>
        </div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{f.type.name}</h1>
        <p className="mt-1.5 text-[15px] text-muted-foreground">
          {f.type.minutes} minutes, {MEET_HOW[f.type.how as MeetHow].toLowerCase()}{f.type.group && ", with other people"}
        </p>
        <PriceLine price={f.price} className="mt-3" />
        {f.type.description && <p className="mt-3 max-w-prose whitespace-pre-wrap text-[15px]">{f.type.description}</p>}
      </header>
      {f.price && !f.price.open ? (
        <CantPay org={f.org} />
      ) : (
        <BookingFlow type={f.type} price={f.price} orgName={f.org.name} orgTimezone={f.org.timezone} known={f.known} prospect={f.known ? p! : null} asked={asked} />
      )}
    </main>
  );
}
