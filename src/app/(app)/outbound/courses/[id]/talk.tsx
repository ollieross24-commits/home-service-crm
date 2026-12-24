"use client";
import Link from "next/link";
import { useState } from "react";
import { Pin, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { TimeAgo } from "@/components/ui/time-ago";
import { MAX_TITLE, MAX_WORDS, repliesText } from "@/lib/course-talk";
import { useRun } from "@/lib/use-run";
import type { AgencyPost } from "@/server/domain/courses/talk";
import { agencyPostAction } from "../actions";

/** What people taking the course wrote, with what needs somebody first. */
export function Talk({ courseId, on, posts, canEdit }: { courseId: string; on: boolean; posts: AgencyPost[]; canEdit: boolean }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [writing, setWriting] = useState(false);
  const [v, setV] = useState({ title: "", body: "", pinned: true });
  return (
    <div className="space-y-4">
      {!on && <Alert tone="warning">The discussion is closed. Nobody can read or write in it until you open it under Settings.</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[60ch] text-[14px] text-muted-foreground">The first thing somebody from the public page writes waits for your OK. After that, their posts show right away.</p>
        {canEdit && on && (
          <Button size="sm" onClick={() => setWriting(true)}>
            <Plus /> Write a post
          </Button>
        )}
      </div>
      {posts.length === 0 ? (
        <EmptyState title="Nothing yet" description="A first post from you gets people going: say hello and ask what they're stuck on." />
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {posts.map((p) => (
            <li key={p.id} className="relative flex items-start justify-between gap-4 py-3.5">
              <div className="min-w-0">
                <Link href={`/outbound/courses/${courseId}/talk/${p.id}`} className="text-[14.5px] font-medium after:absolute after:inset-0 hover:underline">
                  {p.title ?? "Taken down by whoever wrote it"}
                </Link>
                {p.body && <p className="truncate text-[13.5px] text-muted-foreground">{p.body}</p>}
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  {p.by && `${p.by}, `}
                  <TimeAgo date={p.at} />
                  {p.replies > 0 && `, ${repliesText(p.replies)}`}
                  {p.lesson && `, about ${p.lesson}`}
                </p>
              </div>
              <span className="flex shrink-0 items-center gap-2">
                {p.pinned && <Pin className="size-4 text-muted-foreground" aria-label="Pinned" />}
                {p.waiting || p.waitingReplies ? <Badge tone="warning">Waiting for your OK</Badge> : !p.agency && !p.gone && !p.replies ? <Badge tone="info">No reply yet</Badge> : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={writing} onOpenChange={setWriting}>
        <DialogContent title="Write a post" description="Everybody taking the course can read it. Nobody gets an email about it.">
          <DialogBody className="space-y-4">
            <Field label="Title" htmlFor="ct-title" required>
              <Input id="ct-title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={MAX_TITLE} />
            </Field>
            <Field label="Post" htmlFor="ct-body" required hint='Web addresses become links. Start a line with "- " for a list.'>
              <Textarea id="ct-body" rows={7} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} maxLength={MAX_WORDS} />
            </Field>
            <label className="flex items-center justify-between gap-4 text-[13.5px] font-medium">
              Keep it at the top <Switch checked={v.pinned} onCheckedChange={(pinned) => setV({ ...v, pinned })} aria-label="Keep it at the top" />
            </label>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setWriting(false)}>
              Cancel
            </Button>
            <Button loading={pending} disabled={!v.title.trim() || !v.body.trim()} onClick={() => run(() => agencyPostAction({ courseId, ...v }), (r) => router.push(`/outbound/courses/${courseId}/talk/${(r.data as { id: string }).id}`))}>
              Post it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
