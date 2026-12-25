import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { meetingByToken } from "@/server/domain/outbound/bookings";
import { formatPhone } from "@/lib/phone";
import { Meeting } from "./meeting";

export const metadata: Metadata = { title: "Your meeting", robots: { index: false }, referrer: "no-referrer" };

export default async function MeetingPage({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  const m = await meetingByToken(token);
  if (!m) notFound();
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-5 py-8 sm:py-14">
      <div className="mb-8 flex items-center gap-3">
        {m.logoUrl && <Image src={m.logoUrl} alt="" width={36} height={36} unoptimized className="size-9 rounded-md object-contain" />}
        <p className="text-[15px] font-medium">{m.orgName}</p>
      </div>
      <Meeting token={token} m={{ title: m.title, startsAt: m.startsAt.toISOString(), past: m.endsAt < new Date(), how: m.how, place: m.place, status: m.status, timezone: m.timezone, host: m.host, phone: m.phone ? formatPhone(m.phone) : null, canMove: m.canMove, again: m.again, orgName: m.orgName, orgPhone: m.orgPhone, paid: m.paid, repeats: m.repeats, reach: m.reach, next: m.next.map((x) => ({ token: x.token, startsAt: x.startsAt.toISOString() })) }} />
    </main>
  );
}
