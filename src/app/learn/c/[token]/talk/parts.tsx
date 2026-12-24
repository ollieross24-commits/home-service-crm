"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { MAX_TITLE, MAX_WORDS } from "@/lib/course-talk";
import { cn } from "@/lib/utils";
import { helpfulAction, takeDownAction, talkAlertsAction, writePostAction, writeReplyAction } from "../../../actions";

type Alerts = { how: "app" | "email"; on: boolean } | null;
const alertText = { app: "Tell me in Squall when somebody replies to my posts", email: "Email me when somebody replies to my posts" };

const Problem = ({ children }: { children: string }) => (
  <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[14.5px] text-danger">
    {children}
  </p>
);
const Tick = ({ id, on, set, label, disabled }: { id: string; on: boolean; set: (v: boolean) => void; label: string; disabled?: boolean }) => (
  <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15.5px]">
    <input id={id} type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} className="size-[18px] shrink-0 accent-[var(--primary)]" />
    {label}
  </label>
);

/** Sends something and says what went wrong next to it. */
function useSend() {
  const [pending, go] = useTransition();
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const send = (what: () => Promise<ActionState>, then?: (r: ActionState) => void) =>
    go(async () => {
      const r = await what().catch((): ActionState => ({ ok: false, at: Date.now(), message: "That didn't go through. Check your connection and try again." }));
      setErrors(r.ok ? {} : (r.fieldErrors ?? {}));
      setProblem(r.ok || Object.keys(r.fieldErrors ?? {}).length ? null : (r.message ?? "That didn't go through. Try again."));
      if (r.ok) then?.(r);
    });
  /** What was wrong stops showing once somebody starts to fix it. */
  const clear = (k: string) => setErrors((x) => (x[k] ? { ...x, [k]: undefined } : x));
  return { pending, errors, problem, send, clear };
}

export function NewPost({ token, lessons, lesson, alerts, startOpen }: { token: string; lessons: { id: string; title: string }[]; lesson: string | null; alerts: Alerts; startOpen: boolean }) {
  const router = useRouter();
  const { pending, errors, problem, send, clear } = useSend();
  const [open, setOpen] = useState(startOpen);
  const [v, setV] = useState({ title: "", body: "", lessonId: lesson ?? "" });
  const [tell, setTell] = useState(alerts?.on ?? false);
  if (!open)
    return (
      <Button size="lg" onClick={() => setOpen(true)}>
        Write a post
      </Button>
    );
  return (
    <form
      noValidate
      className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        send(() => writePostAction(token, { title: v.title, body: v.body, lessonId: v.lessonId || undefined, alerts: alerts ? tell : undefined }), (r) => router.push(`/learn/c/${token}/talk/${(r.data as { id: string }).id}`));
      }}
    >
      <h2 className="text-[18px] font-semibold">Write a post</h2>
      <Field label="What's it about?" htmlFor="tk-title" required error={errors.title}>
        <Input id="tk-title" value={v.title} onChange={(e) => (setV({ ...v, title: e.target.value }), clear("title"))} maxLength={MAX_TITLE} />
      </Field>
      <Field label="Your question or thought" htmlFor="tk-body" required error={errors.body}>
        <Textarea id="tk-body" rows={5} value={v.body} onChange={(e) => (setV({ ...v, body: e.target.value }), clear("body"))} maxLength={MAX_WORDS} />
      </Field>
      <Field label="Lesson" htmlFor="tk-lesson">
        <Select id="tk-lesson" value={v.lessonId} onChange={(e) => setV({ ...v, lessonId: e.target.value })}>
          <option value="">Not about one lesson</option>
          {lessons.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </Select>
      </Field>
      {alerts && <Tick id="tk-tell" on={tell} set={setTell} label={alertText[alerts.how]} />}
      {problem && <Problem>{problem}</Problem>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={pending}>
          Post it
        </Button>
        {!startOpen && (
          <Button type="button" size="lg" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function Reply({ token, postId }: { token: string; postId: string }) {
  const { pending, errors, problem, send } = useSend();
  const [body, setBody] = useState("");
  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        send(() => writeReplyAction(token, postId, { body }), () => setBody(""));
      }}
    >
      <Field label="Your reply" htmlFor="tk-reply" error={errors.body}>
        <Textarea id="tk-reply" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX_WORDS} />
      </Field>
      {problem && <Problem>{problem}</Problem>}
      <Button type="submit" size="lg" loading={pending} disabled={!body.trim()}>
        Reply
      </Button>
    </form>
  );
}

/** Under each post and reply: say it helped, or take your own words away. */
export function PostActions({ token, id, mine, helped, thanked, waiting, home }: { token: string; id: string; mine: boolean; helped: number; thanked: boolean; waiting: boolean; home?: string }) {
  const router = useRouter();
  const { pending, problem, send } = useSend();
  const [sure, setSure] = useState(false);
  const quiet = "min-h-11 text-[14.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-60";
  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-x-5">
        {mine ? (
          <>
            {helped > 0 && <p className="text-[14.5px] text-muted-foreground">Helped {helped === 1 ? "1 person" : `${helped} people`}</p>}
            {sure ? (
              <>
                <span className="text-[14.5px]">Take it down for good?</span>
                <button type="button" disabled={pending} className={cn(quiet, "font-medium text-danger hover:text-danger")} onClick={() => send(() => takeDownAction(token, id), (r) => (home && (r.data as { whole: boolean }).whole ? router.push(home) : setSure(false)))}>
                  Take it down
                </button>
                <button type="button" className={quiet} onClick={() => setSure(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button type="button" className={quiet} onClick={() => setSure(true)}>
                Take down
              </button>
            )}
          </>
        ) : (
          !waiting && (
            <button type="button" aria-pressed={thanked} disabled={pending} className={cn(quiet, "inline-flex items-center gap-2 hover:no-underline", thanked && "font-medium text-[var(--page-ink)] hover:text-[var(--page-ink)]")} onClick={() => send(() => helpfulAction(token, id, !thanked))}>
              <ThumbsUp className={cn("size-4", thanked && "fill-current")} aria-hidden /> This helped{helped ? <span className="tabular-nums">{helped}</span> : null}
            </button>
          )
        )}
      </div>
      {problem && <Problem>{problem}</Problem>}
    </div>
  );
}

export function AlertsChoice({ token, alerts }: { token: string; alerts: NonNullable<Alerts> }) {
  const { pending, problem, send } = useSend();
  const [on, setOn] = useState(alerts.on);
  return (
    <section id="alerts" className="mt-12 scroll-mt-8 border-t border-border pt-5">
      <Tick
        id="tk-alerts"
        on={on}
        disabled={pending}
        label={alertText[alerts.how]}
        set={(v) => {
          setOn(v);
          send(() => talkAlertsAction(token, v));
        }}
      />
      {problem && <Problem>{problem}</Problem>}
    </section>
  );
}
