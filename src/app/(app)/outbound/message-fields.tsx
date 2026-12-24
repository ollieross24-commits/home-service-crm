"use client";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { MESSAGE_TAGS } from "@/lib/outbound-messages";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { cn } from "@/lib/utils";

export type Words = { channel: "email" | "sms"; subject: string; body: string };
export type Template = { id: string; kind: string; title: string; body: string };
/** What a message can be filled in with: own fields, booking pages, courses and trigger links on top of the usual ones. */
export type Extras = { fields: { key: string; label: string }[]; links: { key: string; name: string }[]; books: { key: string; name: string }[]; courses: { key: string; name: string }[] };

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

/** Saved message, subject, words and fill-ins. Used wherever a message to prospects is written. */
export function MessageFields({ id, v, set, templates, extras, rows = 5, actions, underSubject }: { underSubject?: React.ReactNode; id: string; v: Words; set: (v: Words) => void; templates: Template[]; extras: Extras; rows?: number; actions?: React.ReactNode }) {
  const body = useRef<HTMLTextAreaElement>(null);
  const mine = templates.filter((t) => t.kind === (v.channel === "email" ? "email" : "text"));
  const insert = (tag: string) => {
    const el = body.current;
    const at = el?.selectionStart ?? v.body.length;
    const end = el?.selectionEnd ?? at;
    const text = `{{${tag}}}`;
    set({ ...v, body: v.body.slice(0, at) + text + v.body.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + text.length, at + text.length);
    });
  };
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
        {mine.length > 0 && (
          <Select
            aria-label="Use a saved message"
            className="h-8 w-auto max-w-48 text-[13px]"
            value=""
            onChange={(e) => {
              const t = mine.find((x) => x.id === e.target.value);
              if (t) set({ ...v, subject: v.channel === "email" ? t.title : v.subject, body: t.body });
            }}
          >
            <option value="">Saved messages</option>
            {mine.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </Select>
        )}
        <Select aria-label="Insert a detail" className="h-8 w-auto max-w-48 text-[13px]" value="" onChange={(e) => e.target.value && insert(e.target.value)}>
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
        </Select>
        {actions}
        {v.channel === "sms" && v.body.length > 0 && <span className="ml-auto text-[12.5px] tabular-nums text-muted-foreground">{v.body.length} characters</span>}
      </div>
    </div>
  );
}

const LABEL: Record<(typeof MESSAGE_TAGS)[number], string> = { first_name: "Their first name", company: "Their business", city: "Their city", niche: "Their niche", my_name: "Your first name", my_company: "Your business", my_phone: "Your phone", website_report: "Their website report" };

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
