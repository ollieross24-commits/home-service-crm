"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Briefcase, ChevronRight, FileText, Hash, Paperclip, Plus, Receipt, Search, Send, Trash2, UserRound, UsersRound, X, Target, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Avatar } from "@/components/ui/misc";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MentionBox, WithMentions } from "@/components/mention-box";
import { CARD_KINDS, CARD_LABEL, cardHref, type CardKind, type ChatCard } from "@/lib/chat-cards";
import { cn } from "@/lib/utils";
import { createChannelAction, createGroupAction, deleteChatAction, openDirectAction, postChatAction, shareableAction } from "../actions";

type Ch = { id: string; kind: string; name: string; unread: number; last: string | null; lastAt: string | null; members?: number };
type M = { id: string; userId: string | null; name: string; body: string; at: string; day: string; card: ChatCard | null };

const KIND_ICON: Record<CardKind, LucideIcon> = { customer: UserRound, job: Briefcase, lead: Target, estimate: FileText, invoice: Receipt };

function ChIcon({ kind }: { kind: string }) {
  const cls = "size-3.5";
  return kind === "channel" ? <Hash className={cls} aria-hidden /> : <UsersRound className={cls} aria-hidden />;
}

export function TeamChat({
  me,
  myName,
  canModerate,
  channels,
  activeId,
  picked,
  members,
  messages,
  shareKinds,
}: {
  me: string;
  myName: string;
  canModerate: boolean;
  channels: Ch[];
  activeId: string | null;
  /** True when a conversation was opened on purpose. On a phone that shows the thread instead of the list. */
  picked: boolean;
  members: { userId: string; name: string }[];
  messages: M[];
  shareKinds: CardKind[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [newOpen, setNewOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [card, setCard] = useState<ChatCard | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, activeId]);
  const active = channels.find((c) => c.id === activeId);
  const rooms = channels.filter((c) => c.kind !== "direct");
  const everyone = [...members, { userId: me, name: myName }];
  const dms = channels.filter((c) => c.kind === "direct");
  const dmNames = new Set(dms.map((d) => d.name));
  const title = active ? (active.kind === "channel" ? `#${active.name}` : active.name) : "";

  return (
    <div className="-mx-4 -mb-28 -mt-5 flex h-[calc(100dvh-56px-88px)] lg:-my-5 lg:h-[calc(100dvh-56px)] sm:-mx-6 lg:-mx-8">
      <aside className={cn("w-full flex-col border-r border-border bg-surface md:flex md:w-72", picked ? "hidden" : "flex")}>
        <div className="flex items-center gap-2 border-b border-border p-3">
          <Link href="/inbox" className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Back to inbox">
            <ArrowLeft />
          </Link>
          <h1 className="flex-1 text-[16px] font-semibold">Team chat</h1>
          <Button size="sm" variant="secondary" onClick={() => setGroupOpen(true)}>
            <UsersRound /> New group
          </Button>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 text-[14px]" aria-label="Channels">
          <div className="flex items-center justify-between px-2 pb-1 pt-2 text-[11.5px] font-semibold text-muted-foreground">
            Groups
            <button type="button" aria-label="New channel" onClick={() => setNewOpen(true)} className="rounded p-0.5 hover:bg-surface-2">
              <Plus className="size-3.5" />
            </button>
          </div>
          {rooms.map((c) => (
            <ChannelLink key={c.id} c={c} active={c.id === activeId} />
          ))}
          <div className="px-2 pb-1 pt-4 text-[11.5px] font-semibold text-muted-foreground">Direct messages</div>
          {dms.map((c) => (
            <ChannelLink key={c.id} c={c} active={c.id === activeId} />
          ))}
          {members
            .filter((m) => !dmNames.has(m.name))
            .map((m) => (
              <button
                key={m.userId}
                type="button"
                disabled={pending}
                onClick={() => start(async () => void (await openDirectAction(m.userId)))}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-muted-foreground hover:bg-surface-2"
                aria-label={`Message ${m.name}`}
              >
                <Avatar name={m.name} size={28} />
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                <ChevronRight className="size-4 opacity-40" aria-hidden />
              </button>
            ))}
        </nav>
      </aside>

      <section className={cn("min-w-0 flex-1 flex-col md:flex", picked ? "flex" : "hidden")}>
        <header className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2.5">
          <Link href="/inbox/team" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "md:hidden")} aria-label="All chats">
            <ArrowLeft />
          </Link>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h2>
          {active?.kind === "channel" && active.name === "general" && <span className="text-[12px] text-muted-foreground">Everyone on the team</span>}
          {active?.kind === "group" && <span className="text-[12px] text-muted-foreground">{active.members} people</span>}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6" aria-label="Chat messages">
          {messages.length === 0 && <p className="py-10 text-center text-[13.5px] text-muted-foreground">No messages yet. Say hi.</p>}
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const mine = m.userId === me;
            const run = prev && prev.userId === m.userId && prev.day === m.day;
            return (
              <div key={m.id}>
                {(!prev || prev.day !== m.day) && <p className="py-3 text-center text-[11.5px] font-medium text-muted-foreground">{m.day}</p>}
                <div className={cn("group flex items-end gap-2", mine && "flex-row-reverse", run ? "mt-0.5" : "mt-3")}>
                  {!mine && (run ? <span className="w-[30px] shrink-0" /> : <Avatar name={m.name} size={30} />)}
                  <div className={cn("flex min-w-0 max-w-[80%] flex-col gap-1 sm:max-w-[65%]", mine && "items-end")}>
                    {!run && (
                      <p className="px-1 text-[12px] text-muted-foreground">
                        {!mine && <span className="font-semibold text-foreground">{m.name} </span>}
                        {m.at}
                      </p>
                    )}
                    {m.card && <CardChip card={m.card} mine={mine} />}
                    {m.body && <p className={cn("whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[14px]", mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-surface-2")}>{mine ? m.body : <WithMentions text={m.body} team={everyone} />}</p>}
                  </div>
                  {(mine || canModerate) && (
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
              </div>
            );
          })}
          <div ref={end} />
        </div>
        {activeId && (
          <ActionForm
            key={activeId}
            action={postChatAction}
            resetOnSuccess
            successToast={false}
            onSuccess={() => (setCard(null), router.refresh())}
            className="border-t border-border bg-surface p-3"
          >
            <FormError />
            <input type="hidden" name="channelId" value={activeId} />
            {card && (
              <div className="mb-2 flex items-center gap-2">
                <input type="hidden" name="cardKind" value={card.kind} />
                <input type="hidden" name="cardId" value={card.id} />
                <div className="min-w-0 flex-1">
                  <CardChip card={card} mine={false} preview />
                </div>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the shared record" onClick={() => setCard(null)}>
                  <X />
                </Button>
              </div>
            )}
            <div className="flex items-end gap-2">
              {shareKinds.length > 0 && (
                <Button type="button" variant="secondary" size="icon" className="size-11" aria-label="Share a customer, job or lead" onClick={() => setShareOpen(true)}>
                  <Paperclip />
                </Button>
              )}
              <MentionBox
                team={active?.kind === "channel" ? members : []}
                name="body"
                aria-label="Chat message"
                rows={1}
                placeholder={active?.kind === "channel" ? `Message #${active.name}` : `Message ${active?.name ?? ""}`}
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

      <ShareDialog open={shareOpen} onOpenChange={setShareOpen} kinds={shareKinds} onPick={(c) => (setCard(c), setShareOpen(false))} />

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent title="New channel" description="Open to everyone on the team.">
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

      <Dialog open={groupOpen} onOpenChange={setGroupOpen}>
        <DialogContent title="New group" description="Only the people you add can read it.">
          <ActionForm action={createGroupAction} successToast={false}>
            <DialogBody className="space-y-3">
              <FormError />
              <TextField name="name" label="Group name" placeholder="Weekend crew" required autoFocus />
              <fieldset>
                <legend className="mb-1.5 text-[13px] font-medium">People</legend>
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                  {members.map((m) => (
                    <label key={m.userId} className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 text-[14px] hover:bg-surface-2">
                      <Checkbox name="members" value={m.userId} aria-label={m.name} />
                      <Avatar name={m.name} size={24} /> {m.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </DialogBody>
            <DialogFooter>
              <SubmitButton>Create group</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CardChip({ card, mine, preview }: { card: ChatCard; mine: boolean; preview?: boolean }) {
  const Icon = KIND_ICON[card.kind];
  const body = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Icon className="size-4.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] font-medium text-muted-foreground">{CARD_LABEL[card.kind]}</span>
        <span className="block truncate text-[14px] font-semibold">{card.title}</span>
        {card.subtitle && <span className="block truncate text-[12.5px] text-muted-foreground">{card.subtitle}</span>}
      </span>
      {!preview && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  );
  const cls = cn("flex w-full min-w-[220px] items-center gap-3 rounded-xl border bg-surface p-2.5 text-left shadow-sm", mine ? "border-primary/40" : "border-border");
  return preview ? (
    <div className={cls}>{body}</div>
  ) : (
    <Link href={cardHref(card)} className={cn(cls, "hover:bg-surface-2")} aria-label={`Open ${CARD_LABEL[card.kind].toLowerCase()} ${card.title}`}>
      {body}
    </Link>
  );
}

function ShareDialog({ open, onOpenChange, kinds, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; kinds: CardKind[]; onPick: (c: ChatCard) => void }) {
  const [kind, setKind] = useState<CardKind>(kinds[0] ?? "customer");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ChatCard[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await shareableAction(kind, q);
      if (live) setRows(r);
    }, q ? 200 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, kind, q]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Share in chat" description="Pick a record. Everyone in this chat can tap it to open it, if they have access.">
        <DialogBody className="space-y-3">
          <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Record type">
            {CARD_KINDS.filter((k) => kinds.includes(k)).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => (setKind(k), setRows(null))}
                className={cn("shrink-0 rounded-full border px-3 py-1 text-[13px]", kind === k ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-surface-2")}
              >
                {CARD_LABEL[k]}s
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search records" placeholder={kind === "job" || kind === "estimate" || kind === "invoice" ? "Name or number" : "Name, phone or address"} value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" autoFocus />
          </div>
          <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label="Records to share">
            {rows === null && <li className="py-6 text-center text-[13px] text-muted-foreground">Loading…</li>}
            {rows?.length === 0 && <li className="py-6 text-center text-[13px] text-muted-foreground">Nothing matches.</li>}
            {rows?.map((r) => {
              const Icon = KIND_ICON[r.kind];
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => onPick(r)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface-2">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{r.title}</span>
                      {r.subtitle && <span className="block truncate text-[12.5px] text-muted-foreground">{r.subtitle}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function ChannelLink({ c, active }: { c: Ch; active: boolean }) {
  return (
    <Link href={`/inbox/team?c=${c.id}`} className={cn("flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-surface-2", active && "bg-primary-soft text-primary")}>
      {c.kind === "direct" ? (
        <Avatar name={c.name} size={28} />
      ) : (
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
          <ChIcon kind={c.kind} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn("flex items-baseline gap-2", c.unread > 0 && !active && "font-semibold")}>
          <span className="min-w-0 flex-1 truncate">{c.name}</span>
          {c.lastAt && <span className="shrink-0 text-[11px] font-normal text-muted-foreground">{c.lastAt}</span>}
        </span>
        {c.last && <span className="block truncate text-[12.5px] text-muted-foreground">{c.last}</span>}
      </span>
      {c.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{c.unread}</span>}
    </Link>
  );
}
