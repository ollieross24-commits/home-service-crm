import { meetingIcs } from "@/server/domain/outbound/bookings";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const ics = await meetingIcs(decodeURIComponent((await params).token));
  if (!ics) return new Response("Not found", { status: 404 });
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="meeting.ics"', "Cache-Control": "no-store, private" } });
}
