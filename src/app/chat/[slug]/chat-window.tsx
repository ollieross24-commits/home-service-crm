"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { MAX_CHAT_LENGTH, type ChatLine } from "@/lib/web-chat";

type Chat = { slug: string; name: string; title: string; hello: string; color: string; ink: string; side: string };
type Answer = { ok: boolean; message?: string; fieldErrors?: Record<string, string[] | undefined>; key?: string; line?: ChatLine; lines?: ChatLine[]; gone?: boolean };

const never = () => () => {};
const isPhone = (s: string) => !s.includes("@") && s.replace(/\D/g, "").length >= 7;

/** The secret for this chat lives in this browser only. Some browsers don't allow keeping it: then the chat lasts until the page closes. */
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} },
  drop: (k: string) => { try { localStorage.removeItem(k); } catch {} },
};

export function ChatWindow({ chat, page }: { chat: Chat; page: string | null }) {
  const slot = `chat:${chat.slug}`;
  const ready = useSyncExternalStore(never, () => true, () => false);
  const framed = useSyncExternalStore(never, () => window.parent !== window, () => false);
  const kept = useSyncExternalStore(never, () => store.get(slot), () => null);
  const [started, setStarted] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const key = ended ? null : (started ?? kept);
  const [lines, setLines] = useState<ChatLine[] | null>(null);
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [contact, setContact] = useState("");
  const [textOk, setTextOk] = useState(false);
  const count = lines?.length ?? 0;
  const shown = useRef(true);
  const seen = useRef<number | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const call = useCallback(
    async (body: object): Promise<Answer> => {
      try {
        const r = await fetch(`/api/chat/${encodeURIComponent(chat.slug)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return (await r.json()) as Answer;
      } catch {
        return { ok: false, message: "No connection. Check your internet and try again." };
      }
    },
    [chat.slug],
  );
  const tell = (m: string, extra?: object) => window.parent !== window && window.parent.postMessage({ squallChat: m, ...extra }, "*");

  const read = useCallback(async () => {
    if (!key) return;
    const here = shown.current && document.visibilityState === "visible";
    const r = await call({ do: "read", key, here });
    if (r.gone) {
      store.drop(slot);
      setEnded(true);
      setLines(null);
      return void tell("ended");
    }
    if (!r.lines) return;
    const theirs = r.lines.filter((l) => !l.mine).length;
    // Counted from the last time the window was open, so the bubble shows only what they haven't seen.
    if (here || seen.current === null) seen.current = theirs;
    else if (theirs > seen.current) tell("new", { count: theirs - seen.current });
    setLines(r.lines);
  }, [call, key, slot]);

  // The bubble says when the window is open or closed.
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== window.parent || window.parent === window) return;
      const m = (e.data as { squallChat?: string } | null)?.squallChat;
      if (m === "open" || m === "closed") {
        shown.current = m === "open";
        if (m === "open") void read();
      }
    };
    window.addEventListener("message", on);
    if (window.parent !== window) {
      shown.current = false;
      tell("ready");
    }
    return () => window.removeEventListener("message", on);
  }, [read]);

  // Checks often while they're looking, and slowly when they aren't.
  useEffect(() => {
    if (!key) return;
    let t: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await read();
      t = setTimeout(loop, shown.current && document.visibilityState === "visible" ? 4000 : 20_000);
    };
    void loop();
    return () => clearTimeout(t);
  }, [key, read]);

  useEffect(() => {
    // Only when something new came in: checking again must not pull them away from what they're reading.
    if (count) end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  const start = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setErrs({});
    setMsg(null);
    const r = await call({ do: "start", name: fd.get("name"), contact, textOk: textOk && isPhone(contact), body: fd.get("body"), site: fd.get("site") || undefined, page: page ?? undefined });
    setBusy(false);
    if (!r.ok || !r.key) {
      setErrs(r.fieldErrors ?? {});
      if (!r.fieldErrors) setMsg(r.message ?? "That didn't go. Try again.");
      return;
    }
    store.set(slot, r.key);
    setEnded(false);
    setStarted(r.key);
    tell("started");
  };

  const say = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = String(new FormData(form).get("body") ?? "").trim();
    if (!body || busy) return;
    setBusy(true);
    setMsg(null);
    const r = await call({ do: "say", key, body });
    setBusy(false);
    if (!r.ok || !r.line) return setMsg(r.message ?? "That didn't go. Try again.");
    form.reset();
    const line = r.line;
    setLines((l) => (l?.some((x) => x.id === line.id) ? l : [...(l ?? []), line]));
  };

  const fill = { backgroundColor: chat.color, color: chat.ink };
  return (
    <main className="mx-auto flex h-dvh max-w-lg flex-col bg-surface">
      <header className="flex items-center gap-3 px-4 py-3.5" style={fill}>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[16px] font-semibold">{chat.title}</h1>
          <p className="truncate text-[13px] opacity-90">{chat.name}</p>
        </div>
        {framed && (
          <button type="button" onClick={() => tell("close")} aria-label="Close chat" className="-mr-1.5 grid size-10 place-items-center rounded-md outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-current">
            <X className="size-5" />
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-4" role={key ? "log" : undefined} aria-label={key ? "Messages" : undefined}>
        <p className="w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-surface-2 px-3.5 py-2 text-[14.5px]">{chat.hello}</p>
        {key &&
          lines?.map((l) => (
            <div key={l.id} className={l.mine ? "flex justify-end" : undefined}>
              <p className={`w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[14.5px] ${l.mine ? "rounded-br-sm" : "rounded-bl-sm bg-surface-2"}`} style={l.mine ? fill : undefined}>
                <span className="sr-only">{l.mine ? "You: " : `${chat.name}: `}</span>
                {l.body}
              </p>
            </div>
          ))}
        {key && lines && !lines.some((l) => !l.mine) && <p className="text-[13px] text-muted-foreground">Sent. The answer will show up here, so keep this page open or come back to it later.</p>}
        {ready && !key && (
          <form onSubmit={start} noValidate onChange={(e) => { const n = (e.target as unknown as HTMLInputElement).name; if (errs[n]) setErrs((x) => ({ ...x, [n]: undefined })); }} className="space-y-3 pb-[env(safe-area-inset-bottom)] pt-2">
            <Field label="Your name" error={errs.name}>
              <Input name="name" autoComplete="name" maxLength={80} />
            </Field>
            <Field label="Phone or email" error={errs.contact}>
              <Input name="contact" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" maxLength={200} />
            </Field>
            {isPhone(contact) && (
              <label className="flex items-start gap-2 text-[13.5px]">
                <Checkbox checked={textOk} onCheckedChange={(v) => setTextOk(v === true)} className="mt-0.5" />
                Text me the answer if I&apos;ve left. Reply STOP any time.
              </label>
            )}
            <Field label="Message" error={errs.body}>
              <Textarea name="body" rows={3} maxLength={MAX_CHAT_LENGTH} />
            </Field>
            <input name="site" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-0 w-0" />
            <Button type="submit" size="lg" loading={busy} className="w-full" style={fill}>
              Send
            </Button>
          </form>
        )}
        <div ref={end} />
      </div>

      {msg && <p role="alert" className="mx-4 mb-2 rounded-md bg-danger-soft px-3 py-2 text-[13.5px] text-danger">{msg}</p>}
      {ready && key ? (
        <form onSubmit={say} className="flex items-end gap-2 border-t border-border p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <Textarea
            name="body"
            aria-label="Your message"
            placeholder="Write a message"
            rows={2}
            maxLength={MAX_CHAT_LENGTH}
            className="min-h-[44px] flex-1 resize-none"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <Button type="submit" size="lg" loading={busy} aria-label="Send" style={fill}>
            <Send />
          </Button>
        </form>
      ) : null}
    </main>
  );
}
