"use client";
import { draftText } from "@/lib/use-draft";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, CheckCheck, Clock, Loader2, MessageSquarePlus, PenLine, RotateCcw, Send, StickyNote, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton, useFormState } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { MentionBox, WithMentions } from "@/components/mention-box";
import type { Teammate } from "@/lib/mentions";
import { cn } from "@/lib/utils";
import { MAX_CHAT_LENGTH } from "@/lib/web-chat";
import { draftReplyAction } from "../../ai-actions";
import { addConversationNoteAction, deleteConversationNoteAction, markReadAction, sendAction, updateConversationAction } from "../actions";

type Msg = { id: string; t: number; direction: "inbound" | "outbound"; body: string; media: { url: string; type?: string }[]; status: string; error: string | null; sender: string | null; at: string; day: string };
/** Something the team wrote to each other here. The other side never sees it. */
type Note = { id: string; t: number; body: string; who: string | null; mayDelete: boolean; at: string; day: string };
/** Somebody writing from the business's website. What they typed about themselves is unproven. */
type Web = { email: string | null; phone: string | null; textOk: boolean; page: string | null; here: boolean; looksLike: string | null };
type Conv = { id: string; name: string; phone: string; status: string; unread: number; assignedTo: string | null; customerId: string | null; optedOut: boolean; leadId: string | null; prospectId: string | null; web: Web | null };

const STATUS_ICON: Record<string, React.ReactNode> = {
  queued: <Clock className="size-3" />,
  sent: <Check className="size-3" />,
  delivered: <CheckCheck className="size-3" />,
};

export function Thread({ conv, messages, notes, team, canSend, ai, members, templates }: { conv: Conv; messages: Msg[]; notes: Note[]; team: Teammate[]; canSend: boolean; ai: boolean; members: { userId: string; name: string }[]; templates: { id: string; name: string; body: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, notes.length]);
  const [writing, setWriting] = useState<"reply" | "note">("reply");
  const lines = [...messages.map((m) => ({ ...m, note: false as const })), ...notes.map((n) => ({ ...n, note: true as const }))].sort((a, b) => a.t - b.t);
  useEffect(() => {
    if (conv.unread > 0) void markReadAction(conv.id);
  }, [conv.id, conv.unread]);
  const update = (input: { status?: "open" | "closed"; assignedTo?: string | null }) =>
    start(async () => {
      const r = await updateConversationAction({ id: conv.id, ...input });
      r.ok ? toast.success(r.message) : toast.error(r.message);
      router.refresh();
    });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2.5">
        <Link href="/inbox" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "md:hidden")} aria-label="Back to conversations">
          <ArrowLeft />
        </Link>
        <div className="min-w-[60%] flex-1 sm:min-w-0">
          <h2 className="truncate text-lead font-semibold">{conv.name}</h2>
          <p className="truncate whitespace-nowrap text-small text-muted-foreground">
            {conv.web?.email ? <a href={`mailto:${conv.web.email}`} className="hover:underline">{conv.phone}</a> : conv.web?.phone ? <a href={`tel:+1${conv.web.phone}`} className="hover:underline">{conv.phone}</a> : conv.phone}
          </p>
        </div>
        {conv.customerId ? (
          <Link href={`/customers/${conv.customerId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <UserRound /> Customer
          </Link>
        ) : conv.leadId ? (
          <Link href={`/leads/${conv.leadId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <UserRound /> Lead
          </Link>
        ) : conv.prospectId ? (
          <Link href={`/outbound/prospects/${conv.prospectId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <UserRound /> Prospect
          </Link>
        ) : null}
        {canSend && (
          <>
            <select aria-label="Assign to" className="h-8 rounded-md border border-border bg-surface px-2 text-small" value={conv.assignedTo ?? ""} disabled={pending} onChange={(e) => update({ assignedTo: e.target.value || null })}>
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
            {conv.status === "open" ? (
              <Button size="sm" variant="secondary" loading={pending} onClick={() => update({ status: "closed" })}>
                <Check /> Close
              </Button>
            ) : (
              <Button size="sm" variant="secondary" loading={pending} onClick={() => update({ status: "open" })}>
                <RotateCcw /> Reopen
              </Button>
            )}
          </>
        )}
      </header>
      {conv.web && (
        <p className="border-b border-border bg-surface-2 px-3 py-2 text-small text-muted-foreground sm:px-6">
          {conv.web.page ? `Writing from ${conv.web.page.replace(/^https?:\/\//, "").replace(/\/$/, "")}. ` : "Website chat. "}
          {conv.web.looksLike ? `The ${conv.web.email ? "email" : "number"} matches ${conv.web.looksLike}, but anyone can type it. Check it's them before sharing anything private.` : "Anyone can type any name here, so check who it is before sharing anything private."}
        </p>
      )}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-4 sm:px-6" aria-label="Messages">
        {lines.map((m, i) => {
          const showDay = i === 0 || lines[i - 1].day !== m.day;
          if (m.note) return <NoteLine key={m.id} n={m} team={team} showDay={showDay} />;
          const out = m.direction === "outbound";
          return (
            <div key={m.id}>
              {showDay && <p className="my-3 text-center text-caption font-medium text-muted-foreground">{m.day}</p>}
              <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                <div className="max-w-[80%]">
                  <div className={cn("whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-body", out ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-surface-2", (m.status === "failed" || m.status === "not_sent") && "bg-danger-soft text-foreground")}>
                    {m.body}
                    {m.media.map((x) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a key={x.url} href={x.url} target="_blank" rel="noreferrer"><img src={x.url} alt="Photo from customer" className="mt-1 max-h-60 rounded-lg" /></a>
                    ))}
                  </div>
                  <p className={cn("mt-0.5 flex items-center gap-1 text-micro text-muted-foreground", out && "justify-end")}>
                    {out && m.sender && <span>{m.sender} ·</span>}
                    {m.at}
                    {out && STATUS_ICON[m.status]}
                    {(m.status === "failed" || m.status === "not_sent") && (
                      <span className="flex items-center gap-1 text-danger" title={m.error ?? undefined}>
                        <AlertTriangle className="size-3" /> {m.status === "not_sent" ? "Not sent" : "Failed"}
                      </span>
                    )}
                  </p>
                  {(m.status === "failed" || m.status === "not_sent") && m.error && <p className="text-right text-micro text-danger">{m.error}</p>}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {canSend && (
        <div className="border-t border-border bg-surface p-3">
          <div role="group" aria-label="What to write" className="mb-2 inline-flex rounded-lg bg-surface-2 p-0.5">
            {([["reply", conv.web ? "Reply" : "Text"], ["note", "Note"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={writing === k} onClick={() => setWriting(k)} className={cn("h-8 rounded-md px-3 text-small text-muted-foreground", writing === k && "bg-surface font-medium text-foreground shadow-sm")}>
                {l}
              </button>
            ))}
          </div>
          {/* Both stay, so half a reply is still there after a note. */}
          <div hidden={writing !== "reply"}>
            {conv.optedOut ? (
              <Alert tone="warning">They asked not to be texted. You can text them again once they text START.</Alert>
            ) : (
              <Composer conversationId={conv.id} templates={templates} ai={ai && messages.length > 0} web={conv.web} phone={conv.phone} />
            )}
          </div>
          <div hidden={writing !== "note"}>
            <NoteComposer conversationId={conv.id} team={team} />
          </div>
        </div>
      )}
    </div>
  );
}

function NoteLine({ n, team, showDay }: { n: Note; team: Teammate[]; showDay: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const remove = () =>
    confirm("Delete this note?") &&
    start(async () => {
      const r = await deleteConversationNoteAction(n.id);
      if (!r.ok) toast.error(r.message);
      router.refresh();
    });
  return (
    <div>
      {showDay && <p className="my-3 text-center text-caption font-medium text-muted-foreground">{n.day}</p>}
      <div className="flex justify-end">
        <div className="max-w-[80%]">
          <p className="whitespace-pre-wrap break-words rounded-2xl rounded-br-sm border border-warning/40 bg-warning-soft px-3.5 py-2 text-body">
            <WithMentions text={n.body} team={team} />
          </p>
          <p className="mt-0.5 flex items-center justify-end gap-1 text-micro text-muted-foreground">
            <StickyNote className="size-3" aria-hidden />
            Note from {n.who ?? "a former teammate"}, {n.at}
            {n.mayDelete && (
              <button type="button" aria-label="Delete this note" disabled={pending} onClick={remove} className="-my-1 grid size-7 place-items-center rounded-md hover:bg-surface-2 hover:text-foreground disabled:opacity-60">
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

function NoteComposer({ conversationId, team }: { conversationId: string; team: Teammate[] }) {
  return (
    <ActionForm
      action={addConversationNoteAction}
      resetOnSuccess
      successToast={false}
      // The note itself shows that it worked. Only somebody who got no alert is news.
      onSuccess={(st) => void ((st.data as { missed?: string[] } | undefined)?.missed?.length && toast.warning(st.message))}
    >
      <FormError />
      <input type="hidden" name="conversationId" value={conversationId} />
      <div className="flex items-end gap-2">
        <MentionBox
          team={team}
          name="body"
          aria-label="Note"
          rows={2}
          maxLength={5000}
          placeholder="Write a note for your team"
          className="min-h-[44px] resize-none border-warning/40 bg-warning-soft"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        <SubmitButton size="lg">Add note</SubmitButton>
      </div>
      <p className="mt-1.5 text-caption text-muted-foreground">Only your team sees this.{team.some((t) => !t.me) && " Type @ to mention someone, and they get an alert."}</p>
    </ActionForm>
  );
}

function Composer({ conversationId, templates, ai, web, phone }: { web: Web | null; phone: string; conversationId: string; templates: { id: string; name: string; body: string }[]; ai: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [drafting, startDraft] = useTransition();
  const draft = () =>
    startDraft(async () => {
      const r = await draftReplyAction(conversationId);
      if (!r.ok || !ref.current) return void toast.error(r.message ?? "Couldn't write a draft.");
      ref.current.value = draftText(r);
      setLen(ref.current.value.length);
      ref.current.focus();
    });
  const [len, setLen] = useState(0);
  return (
    <ActionForm action={sendAction} resetOnSuccess successToast={false}>
      <FormError />
      <input type="hidden" name="conversationId" value={conversationId} />
      {web && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
          <span className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", web.here ? "bg-success" : "bg-border-strong")} />
            {web.here ? "They have the chat open" : "They've closed the chat. They'll see this if they come back"}
          </span>
          {web.textOk && web.phone ? (
            // Starts ticked when they've gone. The key makes it follow along as they come and go.
            <label key={String(web.here)} className="flex items-center gap-1.5">
              <input type="checkbox" name="alsoText" value="1" defaultChecked={!web.here} className="size-4 accent-[var(--primary)]" />
              Also text it to {phone}
            </label>
          ) : !web.here && web.email ? (
            <a href={`mailto:${web.email}`} className="text-primary hover:underline">Email them</a>
          ) : !web.here && web.phone ? (
            <a href={`tel:+1${web.phone}`} className="text-primary hover:underline">Call them</a>
          ) : null}
        </div>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          ref={ref}
          name="body"
          aria-label="Message"
          rows={2}
          placeholder={web ? "Write a reply" : "Write a text…"}
          maxLength={web ? MAX_CHAT_LENGTH : undefined}
          className="min-h-[44px] flex-1 resize-none"
          onChange={(e) => setLen(e.target.value.length)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        <SubmitButton size="lg" aria-label={web ? "Send reply" : "Send text"}>
          <Send />
        </SubmitButton>
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-caption text-muted-foreground">
        {templates.length > 0 && (
          <select
            aria-label="Insert saved reply"
            className="h-7 rounded-md border border-border bg-surface px-1.5"
            value=""
            onChange={(e) => {
              const t = templates.find((x) => x.id === e.target.value);
              if (t && ref.current) {
                ref.current.value = t.body;
                setLen(t.body.length);
                ref.current.focus();
              }
            }}
          >
            <option value="">Saved replies…</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        {ai && (
          <button type="button" onClick={draft} disabled={drafting} className="inline-flex items-center gap-1 hover:text-foreground disabled:opacity-60">
            {drafting ? <Loader2 className="size-3.5 animate-spin" /> : <PenLine className="size-3.5" />} {drafting ? "Writing" : "Draft with AI"}
          </button>
        )}
        <Link href="/inbox/new?templates=1" className="inline-flex items-center gap-1 hover:text-foreground">
          <MessageSquarePlus className="size-3.5" /> Manage replies
        </Link>
        <SendResult />
        <span className={cn("ml-auto tabular", !web && len > 160 && "text-warning-text")}>{web ? (len > 1000 ? `${len} of ${MAX_CHAT_LENGTH}` : "Ctrl+Enter to send") : len > 0 ? `${len} · ${Math.max(1, Math.ceil(len / 153))} SMS` : "Ctrl+Enter to send"}</span>
      </div>
    </ActionForm>
  );
}

/** Shows the real outcome of the last send, including "not sent" when Quo isn't connected. */
function SendResult() {
  const { state } = useFormState();
  if (!state.at || !state.message) return null;
  if ((state.data as { warn?: boolean } | undefined)?.warn) return <span className="text-warning-text">{state.message}</span>;
  return state.ok ? <Badge tone="success">{state.message}</Badge> : <Badge tone="danger">{state.message.split(":")[0]}</Badge>;
}
