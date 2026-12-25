"use client";
import { TimeAgo } from "@/components/ui/time-ago";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { markAllNotificationsReadAction, notificationsAction } from "@/app/(app)/shell-actions";

type N = Awaited<ReturnType<typeof notificationsAction>>;

export function NotificationsBell({ initialUnread }: { initialUnread: number }) {
  const [data, setData] = useState<N | null>(null);
  const [unread, setUnread] = useState(initialUnread);
  const [pending, start] = useTransition();

  const load = useCallback(() => {
    start(async () => {
      const d = await notificationsAction();
      setData(d);
      setUnread(d.unread);
    });
  }, []);

  // Light polling so the badge stays current without a page refresh.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") notificationsAction().then((d) => setUnread(d.unread)).catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <Popover onOpenChange={(o) => o && load()}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`} className="relative">
          <Bell />
          {unread > 0 && (
            <span className="absolute right-0 top-0 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-micro font-semibold leading-4 text-surface ring-2 ring-background">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <p className="text-body font-semibold">Notifications</p>
          <Button
            variant="ghost"
            size="sm"
            disabled={!unread}
            onClick={() =>
              start(async () => {
                await markAllNotificationsReadAction();
                load();
              })
            }
          >
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {!data && pending && <p className="px-4 py-6 text-center text-small text-muted-foreground">Loading…</p>}
          {data && data.items.length === 0 && <EmptyState icon={<Bell />} title="You're all caught up" />}
          {data?.items.map((n) => {
            const body = (
              <div className={cn("flex gap-3 border-b border-border px-4 py-3 last:border-0 hover:bg-surface-2", !n.read && "bg-primary-soft/40")}>
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} />
                <div className="min-w-0">
                  <p className="text-body font-medium">{n.title}</p>
                  {n.body && <p className="text-small text-muted-foreground">{n.body}</p>}
                  <p className="mt-0.5 text-caption text-subtle-foreground"><TimeAgo date={n.createdAt} /></p>
                </div>
              </div>
            );
            return n.link ? (
              <Link key={n.id} href={n.link}>
                {body}
              </Link>
            ) : (
              <div key={n.id}>{body}</div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
