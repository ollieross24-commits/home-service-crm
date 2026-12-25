import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { formatInTz } from "@/lib/dates";
import { waitByToken, type WaitState } from "@/server/domain/outbound/waitlist";
import { Leave } from "./leave";

export const metadata: Metadata = { title: "Your place on the waitlist", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const SAYS: Record<WaitState, { title: string; text: string }> = {
  waiting: { title: "You're on the waitlist", text: "It's still full. When a place opens, everybody waiting gets an email, and the first to take it has it." },
  open: { title: "A place is open", text: "Everybody waiting got an email about it, so take it soon if you still want to come." },
  closed: { title: "This time can't be booked any more", text: "It's too close now, or the time was taken off the page." },
  over: { title: "This time has passed", text: "No place opened before it started." },
  booked: { title: "You have a place", text: "The email about your booking has the link to move or cancel it." },
  left: { title: "You're off the waitlist", text: "You won't get any more emails about this time." },
  removed: { title: "You're off the waitlist", text: "You won't get any more emails about this time." },
  canceled: { title: "This meeting is canceled", text: "It isn't happening at this time, so there's nothing to wait for." },
};

export default async function WaitPage({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  const w = await waitByToken(token);
  if (!w) notFound();
  const { title, text } = SAYS[w.state];
  const on = w.state === "waiting" || w.state === "open";
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-5 py-8 sm:py-14">
      <div className="mb-8 flex items-center gap-3">
        {w.org.logoUrl && <Image src={w.org.logoUrl} alt="" width={36} height={36} unoptimized className="size-9 rounded-md object-contain" />}
        <p className="text-[15px] font-medium">{w.org.name}</p>
      </div>
      <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
      <p className="mt-3 text-[18px]">{formatInTz(w.startsAt, w.timezone, "EEEE, MMMM d 'at' h:mm a")}</p>
      <p className="mt-1 text-[15px] text-muted-foreground">
        {w.title}, {w.timezone.split("/").at(-1)!.replaceAll("_", " ")} time
      </p>
      <p className="mt-4 max-w-prose text-[15px]">{text}</p>
      <div className="mt-6 flex flex-wrap gap-2">
        {w.state === "open" && (
          <Link href={w.take} prefetch={false} className={buttonVariants({ size: "lg" })}>
            {w.paid ? "Pay for the place" : "Take the place"}
          </Link>
        )}
        {!on && w.state !== "booked" && w.again && (
          <Link href={w.again} prefetch={false} className={buttonVariants({ size: "lg" })}>
            See other times
          </Link>
        )}
        {on && <Leave token={token} />}
      </div>
    </main>
  );
}
