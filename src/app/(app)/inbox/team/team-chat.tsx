"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Hash, Plus, Send, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Avatar } from "@/components/ui/misc";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createChannelAction, deleteChatAction, openDirectAction, postChatAction } from "../actions";

type Ch = { id: string; kind: string; name: string; unread: number };
type M = { id: string; userId: string | null; name: string; body: string; at: string };

export function TeamChat({ me, canModerate, channels, activeId, members, messages }: { me: string; canModerate: boolean; channels: Ch[]; activeId: string | null; members: { userId: string; name: string }[]; messages: M[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [newOpen, setNewOpen] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, activeId]);
  const active = channels.find((c) => c.id === activeId);
  const dms = channels.filter((c) => c.kind === "direct");
  const dmNames = new Set(dms.map((d) => d.name));
  return (
    <div className="-mx-4 -my-5 flex h-[calc(100dvh-56px)] sm:-mx-6 lg:-mx-8">
      <aside className="hidden w-64 flex-col border-r border-border bg-surface md:flex">
        <div className="flex items-center gap-2 border-b border-border p-3">
          <Link href="/inbox" className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Back to inbox">
            <ArrowLeft />
          </Link>
          <h1 className="text-[16px] font-semibold">Team chat</h1>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 text-[14px]" aria-label="Channels">
          <div className="flex items-center justify-between px-2 pb-1 pt-2 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            Channels
            <button type="button" aria-label="New channel" onClick={() => setNewOpen(true)} className="rounded p-0.5 hover:bg-surface-2">
              <Plus className="size-3.5" />
            </button>
          </div>
          {channels.filter((c) => c.kind === "channel").map((c) => <ChannelLink key={c.id} c={c} active={c.id === activeId} />)}
          <div className="px-2 pb-1 pt-4 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">Direct messages</div>
          {dms.map((c) => <ChannelLink key={c.id} c={c} active={c.id === activeId} />)}
          {members
            .filter((m) => !dmNames.has(m.name))
            .map((m) => (
              <button key={m.userId} type="button" disabled={pending} onClick={() => start(async () => void (await openDirectAction(m.userId)))} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground hover:bg-surface-2">
                <UserRound className="size-3.5" /> {m.name}
              </button>
            ))}
        </nav>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2.5">
          <Link href="/inbox" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "md:hidden")} aria-label="Back to inbox">
            <ArrowLeft />
          </Link>
          <select aria-label="Channel" className="h-8 rounded-md border border-border bg-surface px-2 text-[14px] md:hidden" value={activeId ?? ""} onChange={(e) => router.push(`/inbox/team?c=${e.target.value}`)}>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.kind === "channel" ? `#${c.name}` : c.name}
                {c.unread ? ` (${c.unread})` : ""}
              </option>
            ))}
          </select>
          <h2 className="hidden text-[15px] font-semibold md:block">{active ? (active.kind === "channel" ? `#${active.name}` : active.name) : ""}</h2>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-6" aria-label="Chat messages">
          {messages.length === 0 && <p className="py-10 text-center text-[13.5px] text-muted-foreground">No messages yet. Say hi.</p>}
          {messages.map((m) => (
            <div key={m.id} className="group flex gap-2.5">
              <Avatar name={m.name} size={30} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px]">
                  <span className="font-semibold">{m.name}</span> <span className="text-[11.5px] text-muted-foreground">{m.at}</span>
                </p>
                <p className="whitespace-pre-wrap break-words text-[14px]">{m.body}</p>
              </div>
              {(m.userId === me || canModerate) && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                  aria-label="Delete message"
                  onClick={() =>
                    start(async () => {
                      const r = await deleteChatAction(m.id);
                      if (!r.ok) toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
        {activeId && (
          <ActionForm key={activeId} action={postChatAction} resetOnSuccess successToast={false} onSuccess={() => router.refresh()} className="border-t border-border bg-surface p-3">
            <FormError />
            <input type="hidden" name="channelId" value={activeId} />
            <div className="flex items-end gap-2">
              <Textarea
                name="body"
                aria-label="Chat message"
                rows={1}
                placeholder={active?.kind === "channel" ? `Message #${active.name} — use @name to notify someone` : "Message"}
                className="min-h-[44px] flex-1 resize-none"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <SubmitButton size="lg" aria-label="Send message">
                <Send />
              </SubmitButton>
            </div>
          </ActionForm>
        )}
      </section>
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent title="New channel">
          <ActionForm action={createChannelAction} successToast={false}>
            <DialogBody>
              <FormError />
              <TextField name="name" label="Name" placeholder="crew-north" required autoFocus />
            </DialogBody>
            <DialogFooter>
              <SubmitButton>Create</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ChannelLink({ c, active }: { c: Ch; active: boolean }) {
  return (
    <Link href={`/inbox/team?c=${c.id}`} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2", active && "bg-primary-soft font-medium text-primary", c.unread > 0 && !active && "font-semibold")}>
      {c.kind === "channel" ? <Hash className="size-3.5" /> : <UserRound className="size-3.5" />}
      <span className="min-w-0 flex-1 truncate">{c.name}</span>
      {c.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{c.unread}</span>}
    </Link>
  );
}
