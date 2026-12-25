"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Briefcase, CalendarCheck2, FileSignature, FileText, Link2, Mail, Merge, MessageSquare, Phone, Pin, ShieldCheck, StickyNote, Tag, Trash2, Workflow, ScanSearch, ShoppingBag, UserRound, PanelTop } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { MentionBox, WithMentions } from "@/components/mention-box";
import { formatInTz } from "@/lib/dates";
import { OUTCOME_INFO, type Outcome } from "@/lib/outbound";
import type { Teammate } from "@/lib/mentions";
import { cn } from "@/lib/utils";
import { summarizeProspectAction } from "../../../ai-actions";
import { addNoteAction, changeNoteAction } from "../../crm-actions";
import { useRun } from "@/lib/use-run";

export type Item = { id: string; type: "call" | "note" | "activity"; kind: string; title: string; body: string | null; who: string | null; at: string; pinned?: boolean; callbackAt?: string | null; /** Written in this conversation, and changed there. */ conversationId?: string };
const ICON: Record<string, typeof Phone> = { note: StickyNote, stage: Briefcase, deal: Briefcase, client: Briefcase, tag: Tag, consent: ShieldCheck, email: Mail, sms: MessageSquare, form: FileText, booking: CalendarCheck2, workflow: Workflow, proposal: FileSignature, click: Link2, merge: Merge, report: ScanSearch, order: ShoppingBag, person: UserRound, portal: PanelTop };

export function Timeline({ id, items, tz, canEdit, ai, team }: { team: Teammate[]; id: string; items: Item[]; tz: string; canEdit: boolean; ai: boolean }) {
  const [brief, setBrief] = useState<string | null>(null);
  const [reading, startRead] = useTransition();
  const sumUp = () =>
    startRead(async () => {
      const r = await summarizeProspectAction(id);
      if (r.ok) setBrief((r.data as { text: string }).text);
      else toast.error(r.message ?? "Couldn't sum it up.");
    });
  const { pending, run } = useRun();
  const [note, setNote] = useState("");
  const [only, setOnly] = useState<"all" | "call" | "note">("all");
  const shown = items.filter((i) => only === "all" || i.type === only);
  return (
    <Card>
      <CardHeader
        title="History"
        actions={
          <div className="flex gap-1" role="group" aria-label="Show">
            {([["all", "Everything"], ["call", "Calls"], ["note", "Notes"]] as const).map(([k, l]) => (
              <Button key={k} size="sm" variant={only === k ? "subtle" : "ghost"} aria-pressed={only === k} onClick={() => setOnly(k)}>
                {l}
              </Button>
            ))}
            {ai && items.length > 0 && (
              <Button size="sm" variant="secondary" loading={reading} onClick={sumUp}>
                Sum up
              </Button>
            )}
          </div>
        }
      />
      {brief && (
        <CardBody className="border-b border-border">
          <p className="max-w-prose whitespace-pre-wrap text-[13.5px]">{brief}</p>
          <p className="mt-1 text-[12.5px] text-muted-foreground">Written by AI from the history below. It isn&apos;t saved, so copy anything you want to keep.</p>
        </CardBody>
      )}
      {canEdit && (
        <CardBody className="border-b border-border">
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => addNoteAction(id, note), () => setNote("")); }}>
            <MentionBox team={team} under aria-label="Write a note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={team.some((t) => !t.me) ? "Write a note. Type @ to mention someone" : "Write a note"} className="min-h-14" maxLength={5000} />
            {note.trim() && (
              <Button type="submit" size="sm" loading={pending}>
                Add note
              </Button>
            )}
          </form>
        </CardBody>
      )}
      {shown.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Nothing yet. Calls, notes and changes show up here.</CardBody>
      ) : (
        <ol className="divide-y divide-border">
          {shown.map((i) => {
            const Icon = i.type === "call" ? Phone : ICON[i.kind] ?? StickyNote;
            return (
              <li key={`${i.type}-${i.id}`} className={cn("flex gap-3 px-5 py-3", i.pinned && "bg-warning-soft/40")}>
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px]">
                    {i.conversationId ? (
                      <Link href={`/inbox/${i.conversationId}`} className="font-medium hover:underline">{i.title}</Link>
                    ) : (
                      <span className="font-medium">{i.type === "call" ? OUTCOME_INFO[i.kind as Outcome]?.label ?? i.kind : i.title}</span>
                    )}
                    <span className="text-[12.5px] text-muted-foreground">
                      {"  "}
                      {formatInTz(i.at, tz, "MMM d, h:mm a")}
                      {i.who ? `, ${i.who}` : ""}
                    </span>
                  </p>
                  {i.callbackAt && <p className="text-[12.5px] text-muted-foreground">Call back {formatInTz(i.callbackAt, tz, "EEE MMM d, h:mm a")}</p>}
                  {i.body && <p className="mt-0.5 max-w-prose whitespace-pre-wrap break-words text-[13.5px]">{i.type === "note" ? <WithMentions text={i.body} team={team} /> : i.body}</p>}
                </div>
                {i.type === "note" && canEdit && !i.conversationId && (
                  <div className="flex shrink-0">
                    <Button size="icon-sm" variant="ghost" aria-label={i.pinned ? "Unpin this note" : "Pin this note"} aria-pressed={!!i.pinned} disabled={pending} onClick={() => run(() => changeNoteAction(id, { id: i.id, pinned: !i.pinned }))}>
                      <Pin className={cn(i.pinned && "fill-current")} />
                    </Button>
                    <Button size="icon-sm" variant="danger-ghost" aria-label="Delete this note" disabled={pending} onClick={() => confirm("Delete this note?") && run(() => changeNoteAction(id, { id: i.id, remove: true }))}>
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
