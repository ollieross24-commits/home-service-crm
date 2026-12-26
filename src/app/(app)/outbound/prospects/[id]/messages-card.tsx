"use client";
import { draftText } from "@/lib/use-draft";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Select, Textarea } from "@/components/ui/input";
import { EmailProblem } from "@/components/crm/email-problem";
import { UploadButton } from "@/components/crm/file-upload";
import { formatInTz } from "@/lib/dates";
import type { AddressProblem } from "@/lib/email-problems";
import { answerSubject } from "@/lib/email-reply";
import { FILE_TYPES, MAX_ATTACHED, MAX_ATTACHED_BYTES, TOO_BIG } from "@/lib/shared-files";
import { useRun } from "@/lib/use-run";
import { andList, cn } from "@/lib/utils";
import { draftToProspectAction } from "../../../ai-actions";
import { nothingToAnswerAction } from "../../actions";
import { cancelMessageAction, logReplyAction, retryEmailAction, sendToProspectAction } from "../../message-actions";
import type { ProspectFile } from "./files-card";
import { ChannelTabs, MessageFields, WhenField, type Extras, type Template, type Words } from "../../message-fields";

export type Line = { id: string; channel: "email" | "sms"; out: boolean; subject: string | null; body: string; status: string; error: string | null; at: string; who: string | null; opened: boolean; clicked: boolean; files: string[]; automatic?: boolean; from?: string | null; problem?: { kind: string; note: string } | null };
type Who = { id: string; phone: string; email: string; dndEmail: boolean; dndSms: boolean; consentBasis: string; emailProblem: AddressProblem | null };

export function MessagesCard({ p, items, waiting, conversationId, templates, extras, tz, canEdit, ai, files, repliesOn, since }: { /** Since when they've been waiting for an answer. */ since: string | null; repliesOn: boolean; files: ProspectFile[]; p: Who; items: Line[]; waiting: Line[]; conversationId: string | null; templates: Template[]; extras: Extras; tz: string; canEdit: boolean; ai: boolean }) {
  const { pending, run } = useRun();
  const [drafting, startDraft] = useTransition();
  const [v, setV] = useState<Words>({ channel: p.phone || !p.email ? "sms" : "email", subject: "", body: "" });
  const [at, setAt] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const router = useRouter();
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([]);
  const spare = files.filter((f) => !picked.some((x) => x.id === f.id));
  const heavy = files.filter((f) => picked.some((x) => x.id === f.id)).reduce((n, f) => n + f.bytes, 0) > MAX_ATTACHED_BYTES;
  const [reply, setReply] = useState<string | null>(null);
  const [had, setHad] = useState(false);
  const why = v.channel === "email" ? (!p.email ? "Add their email address to write to them." : p.dndEmail ? "They asked not to be emailed." : null) : !p.phone ? "Add their phone number to text them." : p.dndSms ? "They asked not to be texted." : null;
  const block = why ?? (!p.consentBasis ? "Record why you can message them first, under Email and text consent." : null);
  const shown = all ? items : items.slice(-4);
  const draft = () =>
    startDraft(async () => {
      const r = await draftToProspectAction(p.id, v.channel);
      if (r.ok) setV({ ...v, body: draftText(r) });
      else toast.error(r.message ?? "Couldn't write a draft.");
    });
  const answer = (m: Line) => {
    setV({ ...v, channel: "email", subject: answerSubject(m.subject) });
    // The form is there by the time the page has drawn again.
    requestAnimationFrame(() => document.getElementById("msg-body")?.focus());
  };
  return (
    <Card id="messages" className="scroll-mt-20">
      <CardHeader
        title="Messages"
        description={since ? `They've been waiting for an answer since ${formatInTz(since, tz, "EEE MMM d, h:mm a")}.` : undefined}
        actions={
          <div className="flex flex-wrap gap-1">
            {canEdit && p.email && (
              <Button size="sm" variant="ghost" aria-expanded={reply !== null} onClick={() => setReply(reply === null ? "" : null)}>
                Add their email reply
              </Button>
            )}
            {canEdit && since && (
              <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => nothingToAnswerAction(p.id))}>
                Nothing to answer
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
          <p className="text-small text-muted-foreground">
            {repliesOn
              ? "Answers to emails you send from here show up by themselves. Add one here when somebody wrote to you another way."
              : "Email replies go to your own mailbox. Adding one here keeps the history complete and stops workflows that wait for a reply. Squall can also pick them up by itself: the owner switches that on under Settings, Squall admin."}
          </p>
          <label className="flex items-center gap-2 text-body">
            <input type="checkbox" className="size-4 accent-primary" checked={had} onChange={(e) => setHad(e.target.checked)} /> I already answered them
          </label>
          <Button size="sm" loading={pending} onClick={() => run(() => logReplyAction(p.id, reply, had), () => setReply(null))}>
            Add reply
          </Button>
        </CardBody>
      )}
      {items.length > 0 && (
        <CardBody className="space-y-3 border-b border-border">
          {items.length > shown.length && (
            <button type="button" className="text-small text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => setAll(true)}>
              Show {items.length - shown.length} earlier
            </button>
          )}
          {shown.map((m) => {
            const unsent = m.status === "failed" || m.status === "not_sent";
            const bad = unsent || !!m.problem;
            return (
              <div key={m.id} className={cn("flex flex-col", m.out ? "items-end" : "items-start")}>
                <div className={cn("max-w-[85%] whitespace-pre-wrap wrap-anywhere rounded-xl px-3.5 py-2 text-body", bad ? "bg-danger-soft" : m.out ? "bg-primary-soft text-primary-soft-foreground" : "bg-surface-2")}>
                  {m.channel === "email" && (
                    <span className="mb-1 flex items-center gap-1.5 font-medium">
                      <Mail className="size-3.5 shrink-0" aria-label="Email" /> {m.subject ?? "Email"}
                    </span>
                  )}
                  {m.body}
                  {m.files.map((name, i) => (
                    <span key={i} className="mt-1 flex items-center gap-1.5 text-small">
                      <Paperclip className="size-3.5 shrink-0" aria-label="File" /> <span className="min-w-0 break-all">{name}</span>
                    </span>
                  ))}
                </div>
                <p className={cn("mt-0.5 text-caption text-muted-foreground", bad && "text-danger")}>
                  {unsent ? `Didn't send. ${m.error ?? ""}` : m.problem ? `${formatInTz(m.at, tz, "MMM d, h:mm a")}. ${m.problem.kind === "spam" ? "" : "It came back. "}${m.problem.note}` : [formatInTz(m.at, tz, "MMM d, h:mm a"), m.who, m.automatic ? "automatic reply" : null, m.clicked ? "tapped a link" : m.opened ? "opened" : null].filter(Boolean).join(", ")}
                  {!m.out && m.files.length > 0 && ". The files are in your own mailbox."}
                  {!m.out && m.channel === "email" && canEdit && !m.automatic && p.email && (m.from == null || m.from === p.email.toLowerCase()) && !p.dndEmail && !p.emailProblem && p.consentBasis && (
                    <button type="button" className="ml-2 font-medium text-primary underline-offset-4 hover:underline" onClick={() => answer(m)}>
                      Answer
                    </button>
                  )}
                </p>
              </div>
            );
          })}
        </CardBody>
      )}
      {waiting.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {waiting.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-5 py-2.5 text-body">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{m.subject ?? m.body}</span>
                <span className="text-small text-muted-foreground">
                  {m.channel === "email" ? "Email" : "Text"} for {formatInTz(m.at, tz, "EEE MMM d, h:mm a")}
                  {m.files.length > 0 && `, with ${andList(m.files)}`}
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
          {v.channel === "email" && p.emailProblem ? (
            <EmailProblem problem={p.emailProblem} retry={() => retryEmailAction(p.id)} />
          ) : block ? (
            <Alert tone={why && !/^Add/.test(why) ? "warning" : "info"}>{block}</Alert>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => sendToProspectAction(p.id, { ...v, sendAt: at, fileIds: v.channel === "email" ? picked.map((f) => f.id) : [] }), () => { setV({ ...v, subject: "", body: "" }); setAt(null); setPicked([]); });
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
              {v.channel === "email" && (
                <div className="space-y-2">
                  {picked.length > 0 && (
                    <ul aria-label="Attached files" className="flex flex-wrap gap-2">
                      {picked.map((f) => (
                        <li key={f.id} className="flex max-w-full items-center gap-1.5 rounded-lg border border-border py-1 pl-2.5 pr-1 text-small">
                          <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                          <span className="truncate">{f.name}</span>
                          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Take ${f.name} off`} onClick={() => setPicked(picked.filter((x) => x.id !== f.id))}>
                            <X />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {picked.length < MAX_ATTACHED && (
                    <div className="flex flex-wrap items-center gap-2">
                      {spare.length > 0 && (
                        <Select aria-label="Attach one of their files" className="h-8 w-52 text-small" value="" onChange={(e) => { const f = files.find((x) => x.id === e.target.value); if (f) setPicked([...picked, f]); }}>
                          <option value="">Attach one of their files</option>
                          {spare.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </Select>
                      )}
                      <UploadButton kind="document" entityType="prospect" entityId={p.id} label="Attach from this device" accept={FILE_TYPES} size="sm" variant="ghost" onUploaded={(done) => { setPicked([...picked, ...done].slice(0, MAX_ATTACHED)); router.refresh(); }} />
                    </div>
                  )}
                  {heavy && <Alert tone="warning">{TOO_BIG}</Alert>}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" loading={pending} disabled={(heavy && v.channel === "email") || !v.body.trim() || (v.channel === "email" && !v.subject.trim())}>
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
