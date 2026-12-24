"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Mail, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Textarea } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { draftToProspectAction } from "../../../ai-actions";
import { cancelMessageAction, logReplyAction, sendToProspectAction } from "../../message-actions";
import { ChannelTabs, MessageFields, WhenField, type Extras, type Template, type Words } from "../../message-fields";

export type Line = { id: string; channel: "email" | "sms"; out: boolean; subject: string | null; body: string; status: string; error: string | null; at: string; who: string | null; opened: boolean; clicked: boolean };
type Who = { id: string; phone: string; email: string; dndEmail: boolean; dndSms: boolean; consentBasis: string };

export function MessagesCard({ p, items, waiting, conversationId, templates, extras, tz, canEdit, ai }: { p: Who; items: Line[]; waiting: Line[]; conversationId: string | null; templates: Template[]; extras: Extras; tz: string; canEdit: boolean; ai: boolean }) {
  const { pending, run } = useRun();
  const [drafting, startDraft] = useTransition();
  const [v, setV] = useState<Words>({ channel: p.phone || !p.email ? "sms" : "email", subject: "", body: "" });
  const [at, setAt] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const why = v.channel === "email" ? (!p.email ? "Add their email address to write to them." : p.dndEmail ? "They asked not to be emailed." : null) : !p.phone ? "Add their phone number to text them." : p.dndSms ? "They asked not to be texted." : null;
  const block = why ?? (!p.consentBasis ? "Record why you can message them first, under Email and text consent." : null);
  const shown = all ? items : items.slice(-4);
  const draft = () =>
    startDraft(async () => {
      const r = await draftToProspectAction(p.id, v.channel);
      if (r.ok) setV({ ...v, body: (r.data as { text: string }).text });
      else toast.error(r.message ?? "Couldn't write a draft.");
    });
  return (
    <Card>
      <CardHeader
        title="Messages"
        actions={
          <div className="flex gap-1">
            {canEdit && p.email && (
              <Button size="sm" variant="ghost" aria-expanded={reply !== null} onClick={() => setReply(reply === null ? "" : null)}>
                Add their email reply
              </Button>
            )}
            {conversationId && (
              <Link href={`/inbox/${conversationId}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                Open in inbox
              </Link>
            )}
          </div>
        }
      />
      {reply !== null && (
        <CardBody className="space-y-2 border-b border-border">
          <Textarea aria-label="What they wrote back" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Paste what they wrote" maxLength={5000} autoFocus />
          <p className="text-[12.5px] text-muted-foreground">Email replies go to your own mailbox. Adding one here keeps the history complete and stops workflows that wait for a reply.</p>
          <Button size="sm" loading={pending} onClick={() => run(() => logReplyAction(p.id, reply), () => setReply(null))}>
            Add reply
          </Button>
        </CardBody>
      )}
      {items.length > 0 && (
        <CardBody className="space-y-3 border-b border-border">
          {items.length > shown.length && (
            <button type="button" className="text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => setAll(true)}>
              Show {items.length - shown.length} earlier
            </button>
          )}
          {shown.map((m) => {
            const bad = m.status === "failed" || m.status === "not_sent";
            return (
              <div key={m.id} className={cn("flex flex-col", m.out ? "items-end" : "items-start")}>
                <div className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3.5 py-2 text-[13.5px]", bad ? "bg-danger-soft" : m.out ? "bg-primary-soft text-primary-soft-foreground" : "bg-surface-2")}>
                  {m.channel === "email" && (
                    <span className="mb-1 flex items-center gap-1.5 font-medium">
                      <Mail className="size-3.5 shrink-0" aria-label="Email" /> {m.subject}
                    </span>
                  )}
                  {m.body}
                </div>
                <p className={cn("mt-0.5 text-[12px] text-muted-foreground", bad && "text-danger")}>
                  {bad ? `Didn't send. ${m.error ?? ""}` : [formatInTz(m.at, tz, "MMM d, h:mm a"), m.who, m.clicked ? "tapped a link" : m.opened ? "opened" : null].filter(Boolean).join(", ")}
                </p>
              </div>
            );
          })}
        </CardBody>
      )}
      {waiting.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {waiting.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{m.subject ?? m.body}</span>
                <span className="text-[12.5px] text-muted-foreground">
                  {m.channel === "email" ? "Email" : "Text"} for {formatInTz(m.at, tz, "EEE MMM d, h:mm a")}
                </span>
              </span>
              {canEdit && (
                <Button size="icon-sm" variant="ghost" aria-label="Cancel this message" disabled={pending} onClick={() => run(() => cancelMessageAction(p.id, m.id))}>
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <CardBody className="space-y-3">
          <ChannelTabs value={v.channel} onChange={(channel) => setV({ ...v, channel })} />
          {block ? (
            <Alert tone={why && !/^Add/.test(why) ? "warning" : "info"}>{block}</Alert>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => sendToProspectAction(p.id, { ...v, sendAt: at }), () => { setV({ ...v, subject: "", body: "" }); setAt(null); });
              }}
            >
              <MessageFields
                id="msg"
                v={v}
                set={setV}
                templates={templates}
                extras={extras}
                rows={v.channel === "email" ? 7 : 3}
                actions={
                  ai && (
                    <Button type="button" size="sm" variant="ghost" loading={drafting} onClick={draft}>
                      Draft with AI
                    </Button>
                  )
                }
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" loading={pending} disabled={!v.body.trim() || (v.channel === "email" && !v.subject.trim())}>
                  {at ? "Schedule" : v.channel === "email" ? "Send email" : "Send text"}
                </Button>
                <WhenField id="msg-at" value={at} onChange={setAt} tz={tz} />
              </div>
            </form>
          )}
        </CardBody>
      )}
    </Card>
  );
}
