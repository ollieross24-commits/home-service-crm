import { calendarFeedFor } from "@/server/domain/calendar/feed";
import { rateLimit } from "@/server/security/rate-limit";

/** A team member's calendar subscription (GET /api/calendar/<secret>.ics). Unknown links get a plain 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = token.replace(/\.ics$/i, "");
  if (!(await rateLimit(`calendar-feed:${t.slice(0, 12)}`, 120, 3600))) return new Response("Too many requests", { status: 429 });
  const ics = await calendarFeedFor(t);
  if (!ics) return new Response("Not found", { status: 404 });
  return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=300", "content-disposition": 'inline; filename="squall-jobs.ics"', "x-robots-tag": "noindex" } });
}
