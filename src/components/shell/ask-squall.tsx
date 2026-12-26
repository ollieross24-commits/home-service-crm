"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowUp, BotMessageSquare, Check, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { approveCardAction, askAction, declineCardAction, loadChatAction, newChatAction, openInBusinessAction } from "@/app/(app)/assistant-actions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/dialog";
import { CHAT_MAX, mainStarters, starters, type ChatCard, type ChatItem, type Who } from "@/lib/ai-chat";
import type { BusinessKind } from "@/lib/industries";
import { cn } from "@/lib/utils";

/** Opens the panel from elsewhere on the page, on one of the two AIs, with a question to ask right away or none. */
export const ASK_EVENT = "squall:ask";
export type AskDetail = { who: Who; q: string };
export const openAsk = (who: Who, q = "") => window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail: { who, q } }));
const FAILED = "That didn't work. Try again.";

/** Whose AI answers: the open business's own, or the account's main one. */
export function WhoPicker({ who, name, onPick, className }: { who: Who; name: string; onPick: (w: Who) => void; className?: string }) {
  return (
    <div role="group" aria-label="Ask about" className={cn("flex rounded-lg bg-surface-2 p-0.5 text-small", className)}>
      {(["business", "main"] as const).map((w) => (
        <button
          key={w}
          type="button"
          aria-pressed={who === w}
          onClick={() => onPick(w)}
          className={cn("min-h-9 min-w-0 flex-auto truncate rounded-md px-3 transition-colors sm:min-h-8", who === w ? "bg-surface font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
        >
          {w === "main" ? "All my businesses" : name}
        </button>
      ))}
    </div>
  );
}

/** A question box: it looks things up, and shows a card before it changes anything. */
export function AskSquall({ kind, business, main }: { kind: BusinessKind; business: { id: string; name: string }; main: boolean }) {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<Who>("business");
  const [first, setFirst] = useState<string | null>(null);
  useEffect(() => {
    // The box on the home page opens this panel, with or without a question in it.
    const onAsk = (e: Event) => {
      const { who, q } = (e as CustomEvent<AskDetail>).detail;
      setWho(who);
      setFirst(q || null);
      setOpen(true);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);
  const change = (to: boolean) => {
    if (!to) setFirst(null);
    setOpen(to);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Squall"
        title="Ask Squall"
        className="inline-flex size-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-primary-soft text-small font-medium text-primary-soft-foreground transition-colors hover:bg-primary-soft/70 sm:size-9 xl:h-8 xl:w-auto xl:px-3"
      >
        <BotMessageSquare className="size-[18px] xl:size-4" aria-hidden />
        <span className="hidden xl:inline">Ask Squall</span>
      </button>
      <Sheet open={open} onOpenChange={change}>
        <SheetContent title="Ask Squall" className="w-full sm:w-[440px]">
          <div className="flex h-full flex-col">
            {main && (
              <div className="border-b border-border px-4 py-3">
                <WhoPicker
                  who={who}
                  name={business.name}
                  onPick={(w) => {
                    setFirst(null);
                    setWho(w);
                  }}
                />
              </div>
            )}
            <div className="min-h-0 flex-1">
              <Chat key={`${who}:${business.id}`} who={main ? who : "business"} kind={kind} business={business} first={first} onLeave={() => change(false)} />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Chat({ who, kind, business, first, onLeave }: { who: Who; kind: BusinessKind; business: { id: string; name: string }; first: string | null; onLeave: () => void }) {
  const router = useRouter();
  const [items, setItems] = useState<ChatItem[] | null>(null);
  const [text, setText] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let here = true;
    void loadChatAction(who).then((r) => {
      if (!here) return;
      setItems(r.ok ? (r.data as ChatItem[]) : []);
      if (!r.ok) toast.error(r.message ?? FAILED);
    });
    return () => {
      here = false;
    };
  }, [who]);
  useEffect(() => {
    // Newer browsers hand back a promise here, which an effect mustn't return.
    void end.current?.scrollIntoView({ block: "end" });
  }, [items, asking]);

  const send = async (raw: string) => {
    const t = raw.trim();
    if (!t || asking || !items) return;
    setText("");
    setAsking(t);
    const r = await askAction(who, t).catch(() => null);
    setAsking(null);
    if (r?.ok) setItems((had) => [...(had ?? []), ...(r.data as ChatItem[])]);
    else {
      // Nothing was saved, so the question goes back where it can be sent again.
      setText(t);
      toast.error(r?.message ?? FAILED);
    }
    box.current?.focus();
  };
  // A question typed on the home page goes out once the conversation is open.
  const sent = useRef(false);
  const ready = !!items;
  useEffect(() => {
    if (!ready || !first || sent.current) return;
    sent.current = true;
    void send(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the conversation is there
  }, [ready, first]);
  const patch = (card: Partial<ChatCard> & { id: string }) => setItems((had) => (had ?? []).map((i) => (i.card?.id === card.id ? { ...i, card: { ...i.card, ...card } } : i)));
  const yes = async (card: ChatCard) => {
    patch({ id: card.id, state: "working" });
    const r = await approveCardAction(who, card.id).catch(() => null);
    if (r?.ok) {
      patch(r.data as ChatCard);
      if ((r.data as ChatCard).state === "done") router.refresh();
    } else if (r) {
      toast.error(r.message ?? FAILED);
      const now = await loadChatAction(who).catch(() => null);
      if (now?.ok) setItems(now.data as ChatItem[]);
    } else patch({ id: card.id, state: "working", note: "lost" });
  };
  const no = async (card: ChatCard) => {
    patch({ id: card.id, state: "declined" });
    const r = await declineCardAction(who, card.id).catch(() => null);
    if (!r?.ok) {
      patch({ id: card.id, state: "waiting" });
      toast.error(r?.message ?? FAILED);
    }
  };
  const clear = async () => {
    const r = await newChatAction(who).catch(() => null);
    if (r?.ok) setItems([]);
    else toast.error(r?.message ?? FAILED);
  };

  const empty = items?.length === 0 && !asking;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4" role="log" aria-live="polite" aria-label="Conversation">
        {!items && (
          <p className="flex items-center gap-2 text-small text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Opening your conversation
          </p>
        )}
        {empty && (
          <div>
            <p className="max-w-prose text-body text-muted-foreground">
              {who === "main"
                ? "This is your main AI. It can look things up in every business you own, add up how they're doing, make changes in them and teach each one's own AI."
                : kind === "exterior_cleaning"
                ? "Ask about your schedule, customers, invoices or numbers. It can also book and move jobs, add customers, text them and remember your prices and rules."
                : kind === "vending"
                  ? "Ask which machines need you and what's on your list. It can also add tasks and remember your prices and rules."
                  : "Ask who to call, how the calling goes and what's in your pipeline. It can also add tasks and remember your prices and rules."}{" "}
              You see every change first, and nothing happens until you press its button.
            </p>
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
              {(who === "main" ? mainStarters : starters(kind)).map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => void send(s)} className="w-full px-3 py-2.5 text-left text-body transition-colors first:rounded-t-lg hover:bg-surface-2">
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ul className="space-y-4">
          {items?.map((i) => (
            <li key={i.id} className={cn(i.from === "me" && "flex justify-end")}>
              <span className="sr-only">{i.from === "me" ? "You:" : "Squall:"}</span>
              {i.from === "me" ? <Mine text={i.text} /> : i.text && <p className="whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{i.text}</p>}
              {i.card && <Approval card={i.card} here={business.id} onYes={yes} onNo={no} onLeave={onLeave} />}
            </li>
          ))}
          {asking && (
            <>
              <li className="flex justify-end">
                <Mine text={asking} />
              </li>
              <li className="flex items-center gap-2 text-small text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Looking it up
              </li>
            </>
          )}
        </ul>
        <div ref={end} />
      </div>
      <form
        className="border-t border-border px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <div className="flex items-end gap-2 rounded-lg border border-border-strong bg-surface p-1.5 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
          <textarea
            ref={box}
            rows={1}
            value={text}
            maxLength={CHAT_MAX}
            aria-label="Your question"
            placeholder="Ask or tell it something"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void send(text);
            }}
            className="field-sizing-content max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-lead leading-5 placeholder:text-subtle-foreground focus:outline-none sm:text-body"
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim() || !!asking || !items}>
            <ArrowUp />
          </Button>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 text-caption text-muted-foreground">
          <span>It can be wrong. Check what matters.</span>
          <span className="flex shrink-0 items-center gap-3">
            <Link href={who === "main" ? "/settings/main-ai" : "/settings/ai"} onClick={onLeave} className="hover:text-foreground hover:underline">
              What it knows
            </Link>
            {!!items?.length && !asking && (
              <button type="button" onClick={() => void clear()} className="inline-flex items-center gap-1 hover:text-foreground">
                <RotateCcw className="size-3" aria-hidden /> New chat
              </button>
            )}
          </span>
        </div>
      </form>
    </div>
  );
}

const Mine = ({ text }: { text: string }) => <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-surface-2 px-3.5 py-2 text-body [overflow-wrap:anywhere]">{text}</p>;

function Approval({ card, here, onYes, onNo, onLeave }: { card: ChatCard; here: string; onYes: (c: ChatCard) => void; onNo: (c: ChatCard) => void; onLeave: () => void }) {
  return (
    <section aria-label={card.title} className="mt-2 rounded-lg border border-border-strong bg-surface">
      <h3 className="border-b border-border px-3.5 py-2.5 text-body font-semibold">{card.title}</h3>
      <dl className="space-y-2 px-3.5 py-3">
        {card.lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2 text-small">
            <dt className={l.label === "Check" ? "font-medium text-warning-text" : "text-muted-foreground"}>{l.label}</dt>
            <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{l.value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center justify-end gap-2 border-t border-border px-3.5 py-2.5 text-small" aria-live="polite">
        {card.state === "waiting" ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => onNo(card)}>
              Don&apos;t
            </Button>
            <Button size="sm" onClick={() => onYes(card)}>
              {card.action}
            </Button>
          </>
        ) : card.state === "working" && !card.note ? (
          <span className="mr-auto flex items-center gap-2 text-muted-foreground">
            Started. If this doesn&apos;t change in a minute, check whether it happened before you ask again.
          </span>
        ) : card.state === "working" ? (
          <span className="mr-auto text-warning-text">The connection dropped. Check whether it happened before you ask again.</span>
        ) : card.state === "done" ? (
          <>
            <span className="mr-auto flex items-center gap-1.5 text-success">
              <Check className="size-4" aria-hidden /> {card.note ?? "Done"}
            </span>
            {card.href && card.business && card.business.id !== here && !card.href.startsWith("/settings/main-ai") ? (
              <OpenThere id={card.business.id} href={card.href} label={`Open in ${card.business.name}`} onLeave={onLeave} />
            ) : card.href && (
              <Link href={card.href} onClick={onLeave} className="font-medium text-primary hover:underline">
                Open
              </Link>
            )}
          </>
        ) : (
          <span className={cn("mr-auto flex items-center gap-1.5", card.state === "failed" ? "text-danger" : "text-muted-foreground")}>
            <X className="size-4 shrink-0" aria-hidden /> {card.state === "failed" ? (card.note ?? "It didn't work. Nothing was changed.") : "You said no. Nothing was changed."}
          </span>
        )}
      </div>
    </section>
  );
}

/** The page is in another business, so that one is opened first. */
function OpenThere({ id, href, label, onLeave }: { id: string; href: string; label: string; onLeave: () => void }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const going = openInBusinessAction(id, href);
          onLeave();
          const r = await going;
          if (r && !r.ok) toast.error(r.message ?? FAILED);
        })
      }
      className="text-right font-medium text-primary hover:underline disabled:opacity-60"
    >
      {label}
    </button>
  );
}
