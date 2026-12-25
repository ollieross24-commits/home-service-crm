"use client";
import { useRef, useState } from "react";
import { SquareMousePointer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { MESSAGE_TAGS, buttonText } from "@/lib/outbound-messages";
import { readyMessages } from "@/lib/ready-messages";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import type { EmailPreview } from "@/server/domain/outbound";
import { saveScriptAction } from "./actions";
import { previewEmailAction } from "./message-actions";
import { SeenEmail } from "./seen-email";

export type Words = { channel: "email" | "sms"; subject: string; body: string };
export type Template = { id: string; kind: string; title: string; body: string };
/** What a message can be filled in with: own fields, saved details, booking pages, courses and trigger links on top of the usual ones. */
export type Extras = { fields: { key: string; label: string }[]; links: { key: string; name: string }[]; books: { key: string; name: string }[]; courses: { key: string; name: string }[]; saved: { key: string; name: string }[] };

export function ChannelTabs({ value, onChange, allow = ["sms", "email"] }: { value: "email" | "sms"; onChange: (c: "email" | "sms") => void; allow?: ("email" | "sms")[] }) {
  return (
    <div role="group" aria-label="Send as" className="inline-flex rounded-lg bg-surface-2 p-0.5">
      {allow.map((c) => (
        <button key={c} type="button" aria-pressed={value === c} onClick={() => onChange(c)} className={cn("h-8 rounded-md px-3 text-[13px] text-muted-foreground", value === c && "bg-surface font-medium text-foreground shadow-sm")}>
          {c === "sms" ? "Text" : "Email"}
        </button>
      ))}
    </div>
  );
}

/** Saved message, subject, words, buttons and fill-ins, and how an email will look. `auto` is for emails that go out by themselves, which follow the business's look. */
export function MessageFields({ id, v, set, templates, extras, rows = 5, actions, underSubject, auto = false, ready: ready_ = true }: { auto?: boolean; /** Offer the ready-made ones, and saving this one. Not where the message has to carry a link of its own. */ ready?: boolean; underSubject?: React.ReactNode; id: string; v: Words; set: (v: Words) => void; templates: Template[]; extras: Extras; rows?: number; actions?: React.ReactNode }) {
  const body = useRef<HTMLTextAreaElement>(null);
  const mine = templates.filter((t) => t.kind === (v.channel === "email" ? "email" : "text"));
  const ready = ready_ ? readyMessages(v.channel, extras.books[0]?.key ?? null) : [];
  const [making, setMaking] = useState(false);
  /** The preview, and the words it was made from: once those change it's out of date. */
  const [seen, setSeen] = useState<(EmailPreview & { of: string }) | null>(null);
  const now = `${v.subject}\n${v.body}`;
  const { pending, run } = useRun();
  const put = (text: string, before = v.body.slice(0, body.current?.selectionStart ?? v.body.length), after = v.body.slice(body.current?.selectionEnd ?? v.body.length)) => {
    set({ ...v, body: before + text + after });
    const at = before.length + text.length;
    requestAnimationFrame(() => {
      body.current?.focus();
      body.current?.setSelectionRange(at, at);
    });
  };
  /** Puts a message in the box. What was there can come back. */
  const start = (m: { subject: string; body: string }) => {
    const before = v;
    set({ ...v, subject: v.channel === "email" ? m.subject : v.subject, body: m.body });
    if (before.body.trim() && before.body !== m.body && !mine.some((t) => t.body === before.body) && !ready.some((r) => r.body === before.body)) toast("Your own words were replaced", { action: { label: "Undo", onClick: () => set(before) } });
  };
  const saving = useRun();
  const title = (v.channel === "email" ? v.subject : v.body.replace(/\s+/g, " ").slice(0, 60)).trim();
  // Only words of their own, and only once.
  const save = ready_ && !!title && !!v.body.trim() && !mine.some((t) => t.body.trim() === v.body.trim()) && !ready.some((r) => r.body === v.body);
  // A button needs a line of its own.
  const putButton = (text: string) => {
    const before = v.body.slice(0, body.current?.selectionEnd ?? v.body.length).trimEnd();
    const after = v.body.slice(body.current?.selectionEnd ?? v.body.length).trimStart();
    put(text, before && `${before}\n\n`, `\n\n${after}`);
    setMaking(false);
  };
  if (seen?.of === now && v.channel === "email") return <SeenEmail id={id} seen={seen} draft={{ subject: v.subject, body: v.body, auto }} onBack={() => setSeen(null)} />;
  return (
    <div className="space-y-3">
      {v.channel === "email" && (
        <Field label="Subject" htmlFor={`${id}-subject`}>
          <Input id={`${id}-subject`} value={v.subject} onChange={(e) => set({ ...v, subject: e.target.value })} maxLength={200} />
        </Field>
      )}
      {v.channel === "email" && underSubject}
      <Field label="Message" htmlFor={`${id}-body`}>
        <Textarea ref={body} id={`${id}-body`} rows={rows} value={v.body} onChange={(e) => set({ ...v, body: e.target.value })} maxLength={v.channel === "sms" ? 1000 : 10_000} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        {(mine.length > 0 || ready.length > 0) && (
          <Select
            aria-label="Start from a message"
            className="h-8 w-52 text-[13px]"
            value=""
            onChange={(e) => {
              const t = mine.find((x) => x.id === e.target.value);
              const r = ready.find((x) => x.name === e.target.value);
              if (t) start({ subject: t.title, body: t.body });
              else if (r) start(r);
            }}
          >
            <option value="">Start from a message</option>
            {mine.length > 0 && (
              <optgroup label="Saved by you">
                {mine.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </optgroup>
            )}
            {[...new Set(ready.map((r) => r.group))].map((g) => (
              <optgroup key={g} label={g}>
                {ready.filter((r) => r.group === g).map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        )}
        <Select aria-label="Insert a detail" className="h-8 w-auto max-w-48 text-[13px]" value="" onChange={(e) => e.target.value && put(`{{${e.target.value}}}`)}>
          <option value="">Insert a detail</option>
          {MESSAGE_TAGS.map((t) => (
            <option key={t} value={t}>
              {LABEL[t]}
            </option>
          ))}
          {extras.fields.length > 0 && (
            <optgroup label="Your fields">
              {extras.fields.map((f) => (
                <option key={f.key} value={`custom.${f.key}`}>
                  {f.label}
                </option>
              ))}
            </optgroup>
          )}
          {extras.saved.length > 0 && (
            <optgroup label="Saved details">
              {extras.saved.map((d) => (
                <option key={d.key} value={`saved.${d.key}`}>
                  {d.name}
                </option>
              ))}
            </optgroup>
          )}
          <LinkOptions extras={extras} />
        </Select>
        {v.channel === "email" && (
          <>
            <Button type="button" size="sm" variant="ghost" aria-expanded={making} onClick={() => setMaking(!making)}>
              <SquareMousePointer /> Add a button
            </Button>
            <Button type="button" size="sm" variant="ghost" loading={pending} disabled={!v.body.trim()} onClick={() => run(() => previewEmailAction({ subject: v.subject, body: v.body, auto }), (r) => setSeen({ ...(r.data as EmailPreview), of: now }))}>
              Preview
            </Button>
          </>
        )}
        {save && (
          <Button type="button" size="sm" variant="ghost" loading={saving.pending} onClick={() => saving.run(() => saveScriptAction(null, v.channel === "email" ? "email" : "text", title, v.body))}>
            Save to use again
          </Button>
        )}
        {actions}
        {v.channel === "sms" && v.body.length > 0 && <span className="ml-auto text-[12.5px] tabular-nums text-muted-foreground">{v.body.length} characters</span>}
      </div>
      {making && v.channel === "email" && <ButtonMaker id={id} extras={extras} onAdd={putButton} onClose={() => setMaking(false)} />}
    </div>
  );
}

function LinkOptions({ extras }: { extras: Extras }) {
  return (
    <>
      {extras.books.length > 0 && (
        <optgroup label="Booking pages">
          {extras.books.map((b) => (
            <option key={b.key} value={`book.${b.key}`}>
              {b.name}
            </option>
          ))}
        </optgroup>
      )}
      {extras.courses.length > 0 && (
        <optgroup label="Courses, as their own link">
          {extras.courses.map((c) => (
            <option key={c.key} value={`course.${c.key}`}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
      {extras.links.length > 0 && (
        <optgroup label="Trigger links">
          {extras.links.map((l) => (
            <option key={l.key} value={`link.${l.key}`}>
              {l.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

/** Words and where they lead. Written into the message as [words](address), on a line of its own. */
function ButtonMaker({ id, extras, onAdd, onClose }: { id: string; extras: Extras; onAdd: (text: string) => void; onClose: () => void }) {
  const [words, setWords] = useState("");
  const [to, setTo] = useState(extras.books[0] ? `book.${extras.books[0].key}` : "web");
  const [url, setUrl] = useState("");
  const full = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const web = URL.canParse(full) && new URL(full).hostname.includes(".") ? new URL(full).href : null;
  const add = () => onAdd(buttonText(words, to === "web" ? web! : `{{${to}}}`));
  const ready = !!words.trim() && (to !== "web" || !!web);
  return (
    <div role="group" aria-label="Add a button" className="space-y-3 rounded-lg bg-surface-2 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Words on it" htmlFor={`${id}-bw`}>
          <Input id={`${id}-bw`} autoFocus value={words} onChange={(e) => setWords(e.target.value)} placeholder="Book a call" maxLength={60} />
        </Field>
        <Field label="Where it goes" htmlFor={`${id}-bt`}>
          <Select id={`${id}-bt`} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="web">A web address</option>
            <option value="website_report">Their website report</option>
            <option value="payment_link">What you asked them to pay</option>
            <LinkOptions extras={extras} />
          </Select>
        </Field>
      </div>
      {to === "web" && (
        <Field label="Web address" htmlFor={`${id}-bu`}>
          <Input id={`${id}-bu`} inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yoursite.com/offer" maxLength={1000} onKeyDown={(e) => {
            // The message's own form must not send when someone presses Enter here.
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (ready) add();
          }} />
        </Field>
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={!ready} onClick={add}>
          Add it
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

const LABEL: Record<(typeof MESSAGE_TAGS)[number], string> = { first_name: "Their first name", company: "Their business", city: "Their city", niche: "Their niche", my_name: "Your first name", my_company: "Your business", my_phone: "Your phone", website_report: "Their website report", payment_link: "Link to pay what you asked for" };

/** Now, or a time in the business's own time zone. */
export function WhenField({ id, value, onChange, tz }: { id: string; value: string | null; onChange: (iso: string | null) => void; tz: string }) {
  return value === null ? (
    <Button type="button" size="sm" variant="ghost" onClick={() => onChange(new Date(Date.now() + 24 * 3600_000).toISOString())}>
      Send later
    </Button>
  ) : (
    <span className="flex items-center gap-1">
      <Input id={id} aria-label="Send at" type="datetime-local" className="h-8 w-52 text-[13px]" value={isoToLocalInput(value, tz)} onChange={(e) => onChange(localInputToIso(e.target.value, tz) ?? value)} />
      <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
        Send now instead
      </Button>
    </span>
  );
}
