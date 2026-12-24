"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, MessageSquareOff, MessageSquare, MoreHorizontal, Pin, PinOff, Trash2, User } from "lucide-react";
import { RichText } from "@/components/learn/rich-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { TimeAgo } from "@/components/ui/time-ago";
import { MAX_WORDS, repliesText } from "@/lib/course-talk";
import { useRun } from "@/lib/use-run";
import type { AgencyPost } from "@/server/domain/courses/talk";
import { agencyReplyAction, muteAction, pinPostAction, removePostAction, showPostAction } from "../../../actions";

export function Thread({ course, post, replies, canEdit }: { course: { id: string; title: string; live: boolean; talk: boolean }; post: AgencyPost; replies: AgencyPost[]; canEdit: boolean }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [body, setBody] = useState("");
  const [removing, setRemoving] = useState<AgencyPost | null>(null);

  const one = (p: AgencyPost, root: boolean) => (
    <article className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px]">
          <span className="font-semibold">{p.by ?? "Taken down by whoever wrote it"}</span>
          {p.agency && <Badge>Your team</Badge>}
          {p.member?.muted && <Badge>Can&apos;t write</Badge>}
          {p.waiting && <Badge tone="warning">Waiting for your OK</Badge>}
          <span className="text-[12.5px] text-muted-foreground">
            <TimeAgo date={p.at} />
          </span>
        </p>
        <div className="mt-2 [&_*]:!text-[15px]">{p.agency ? <RichText body={p.body} /> : <p className="max-w-[68ch] whitespace-pre-line break-words leading-[1.6]">{p.body}</p>}</div>
        {(p.helped > 0 || (root && p.lesson)) && <p className="mt-2 text-[12.5px] text-muted-foreground">{[root && p.lesson ? `About ${p.lesson}` : null, p.helped ? `Helped ${p.helped === 1 ? "1 person" : `${p.helped} people`}` : null].filter(Boolean).join(". ")}</p>}
        {canEdit && p.waiting && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={pending} onClick={() => run(() => showPostAction(p.id))}>
              <Check /> It&apos;s OK, show it
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setRemoving(p)}>
              Take it down
            </Button>
          </div>
        )}
      </div>
      {canEdit && (
        <Dropdown>
          <DropdownTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More for ${p.by ? `what ${p.by} wrote` : "this post"}`}>
              <MoreHorizontal />
            </Button>
          </DropdownTrigger>
          <DropdownContent>
            {root && !p.gone && (
              <DropdownItem onSelect={() => run(() => pinPostAction(p.id, !p.pinned))}>
                {p.pinned ? <PinOff /> : <Pin />} {p.pinned ? "Don't keep it at the top" : "Keep it at the top"}
              </DropdownItem>
            )}
            {p.member?.prospectId && (
              <DropdownItem onSelect={() => router.push(`/outbound/prospects/${p.member!.prospectId}`)}>
                <User /> Open their record
              </DropdownItem>
            )}
            {p.member && (
              <DropdownItem onSelect={() => run(() => muteAction(p.member!.id, !p.member!.muted))}>
                {p.member.muted ? <MessageSquare /> : <MessageSquareOff />} {p.member.muted ? "Let them write again" : "Stop them writing"}
              </DropdownItem>
            )}
            <DropdownItem onSelect={() => setRemoving(p)}>
              <Trash2 /> Take it down
            </DropdownItem>
          </DropdownContent>
        </Dropdown>
      )}
    </article>
  );

  return (
    <>
      <PageHeader title={post.title ?? "Taken down by whoever wrote it"} description={post.pinned ? "Kept at the top of the discussion." : undefined} />
      <div className="max-w-3xl space-y-4">
        {!(course.live && course.talk) && <Alert tone="warning">{course.live ? "The discussion is closed" : "The course is off"}, so nobody can read this right now.</Alert>}
        <Card>
          <CardBody>{one(post, true)}</CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-5">
            <h2 className="text-[15px] font-semibold">{replies.length ? repliesText(replies.length) : "No replies yet"}</h2>
            {replies.length > 0 && (
              <ol className="divide-y divide-border">
                {replies.map((r) => (
                  <li key={r.id} className="py-4 first:pt-0 last:pb-0">
                    {one(r, false)}
                  </li>
                ))}
              </ol>
            )}
            {canEdit && (
              <form
                className="space-y-3 border-t border-border pt-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => agencyReplyAction(post.id, body), () => setBody(""));
                }}
              >
                <Field label="Your reply" htmlFor="ct-reply" hint={post.waiting ? "Replying also lets everybody see the post." : "Shown with your name and your business."}>
                  <Textarea id="ct-reply" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX_WORDS} />
                </Field>
                <Button type="submit" loading={pending} disabled={!body.trim()}>
                  Reply
                </Button>
              </form>
            )}
          </CardBody>
        </Card>
      </div>

      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent size="sm" title="Take this down?" description={removing?.id === post.id && replies.length ? `${replies.length === 1 ? "The reply" : `The ${replies.length} replies`} under it go too. It can't be brought back.` : "It can't be brought back."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                run(() => removePostAction(removing!.id), () => {
                  if (removing!.id === post.id) router.push(`/outbound/courses/${course.id}?tab=talk`);
                  setRemoving(null);
                })
              }
            >
              Take it down
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
