import Link from "next/link";
import type { ReactNode } from "react";
import { MessagesSquare, PenSquare } from "lucide-react";
import type { Actor } from "@/server/domain/_core/actor";
import { can } from "@/server/domain/_core/actor";
import { listConversations, teamChatUnread, type ConversationFilter } from "@/server/domain/inbox";
import { quoStatus } from "@/server/integrations/sms/quo-connect";
import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { ConversationSearch } from "./search";

const FILTERS: { key: ConversationFilter; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "unread", label: "Unread" },
  { key: "mine", label: "Mine" },
  { key: "closed", label: "Closed" },
];

/** Two-pane inbox: conversation list on the left, the open thread (children) on the right. On phones only one pane shows. */
export async function InboxShell({ actor, activeId, filter, q, children }: { actor: Actor; activeId?: string; filter: ConversationFilter; q?: string; children: ReactNode }) {
  const [rows, chatUnread] = await Promise.all([listConversations(actor, { filter, q }), teamChatUnread(actor)]);
  const sms = (await quoStatus(actor.organizationId));
  const today = fmtTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const qs = (f: string) => `?filter=${f}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <div className="-mx-4 -mb-28 -mt-5 flex h-[calc(100dvh-56px-88px)] lg:-my-5 lg:h-[calc(100dvh-56px)] sm:-mx-6 lg:-mx-8">
      <AutoRefresh />
      <aside className={cn("flex w-full flex-col border-r border-border bg-surface md:w-80 lg:w-96", activeId && "hidden md:flex")}>
        <div className="flex items-center gap-2 border-b border-border p-3">
          <h1 className="text-[16px] font-semibold">Inbox</h1>
          <div className="ml-auto flex gap-1">
            {can(actor, "inbox.team_chat") && (
              <Link href="/inbox/team" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                <MessagesSquare /> Team{chatUnread > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{chatUnread}</span>}
              </Link>
            )}
            {can(actor, "inbox.send") && (
              <Link href="/inbox/new" className={buttonVariants({ size: "sm" })} aria-label="New text">
                <PenSquare /> New
              </Link>
            )}
          </div>
        </div>
        {!sms.connected && (
          <div className="border-b border-border p-3">
            <Alert tone="warning">
              Quo isn&apos;t connected, so texts can&apos;t be sent or received yet.{" "}
              <Link href="/settings/integrations" className="underline">
                Set it up
              </Link>
            </Alert>
          </div>
        )}
        <div className="space-y-2 border-b border-border p-3">
          <ConversationSearch />
          <div className="flex gap-1">
            {FILTERS.map((f) => (
              <Link key={f.key} href={`/inbox${qs(f.key)}`} className={cn("rounded-md px-2.5 py-1 text-[13px]", filter === f.key ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:bg-surface-2")}>
                {f.label}
              </Link>
            ))}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto" aria-label="Conversations">
          {rows.length === 0 && <li className="p-6 text-center text-[13.5px] text-muted-foreground">No conversations</li>}
          {rows.map(({ c, customerName, assigneeName }) => {
            const web = c.channel === "web";
            // In a website chat the name is only what somebody typed, so it never shows as one of your customers.
            const name = web ? (c.contactName ?? "Website chat") : (customerName ?? c.contactName ?? formatPhone(c.contactPhone));
            const at = c.lastMessageAt ? fmtTz(c.lastMessageAt, actor.timezone, fmtTz(c.lastMessageAt, actor.timezone, "yyyy-MM-dd") === today ? "h:mm a" : "MMM d") : "";
            return (
              <li key={c.id}>
                <Link href={`/inbox/${c.id}${qs(filter)}`} className={cn("block border-b border-border px-3 py-2.5 hover:bg-surface-2", c.id === activeId && "bg-primary-soft/60")}>
                  <div className="flex items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-[14px]", c.unreadCount > 0 ? "font-semibold" : "font-medium")}>{name}</span>
                    <span className="shrink-0 text-[11.5px] text-muted-foreground">{at}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-[13px]", c.unreadCount > 0 ? "text-foreground" : "text-muted-foreground")}>{c.lastMessagePreview}</span>
                    {c.unreadCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground">{c.unreadCount}</span>}
                  </div>
                  {(web || assigneeName) && <p className="text-[11.5px] text-subtle-foreground">{[web && "Website chat", assigneeName && `→ ${assigneeName}`].filter(Boolean).join(" ")}</p>}
                </Link>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className={cn("min-w-0 flex-1 flex-col bg-background", activeId ? "flex" : "hidden md:flex")}>{children}</section>
    </div>
  );
}
