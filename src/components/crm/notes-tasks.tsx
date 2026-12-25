"use client";
import type { TaskEvery } from "@/lib/repeats";
import { RepeatSelect } from "@/components/repeat-select";
import { TimeAgo } from "@/components/ui/time-ago";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pin, PinOff, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MentionBox, WithMentions } from "@/components/mention-box";
import { Checkbox } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { addNoteAction, createTaskAction, deleteNoteAction, deleteTaskAction, pinNoteAction, setTaskDoneAction, stopRepeatingAction } from "@/app/(app)/crm-actions";
import type { ActionState } from "@/lib/action-state";
import type { Teammate } from "@/lib/mentions";

type Entity = "customer" | "lead" | "job" | "estimate";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<ActionState>, quiet = false) =>
      start(async () => {
        const r = await fn();
        if (!r.ok) toast.error(r.message ?? "Failed");
        else if (!quiet && r.message) toast.success(r.message);
        router.refresh();
      }),
  };
}

export function NotesPanel({ entityType, entityId, path, notes, canEdit, team }: { /** Who can be mentioned. */ team: Teammate[]; entityType: Entity; entityId: string; path: string; notes: { id: string; body: string; pinned: boolean; createdAt: string; authorName: string | null }[]; canEdit: boolean }) {
  const [body, setBody] = useState("");
  const { run, pending } = useRun();
  return (
    <div className="space-y-3">
      {canEdit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            run(async () => {
              const r = await addNoteAction(entityType, entityId, body, path);
              if (r.ok) setBody("");
              return r;
            });
          }}
          className="space-y-2"
        >
          <MentionBox team={team} under value={body} onChange={(e) => setBody(e.target.value)} placeholder={team.some((t) => !t.me) ? "Add an internal note (customers never see these). Type @ to mention someone" : "Add an internal note (customers never see these)"} rows={2} aria-label="New note" />
          <div className="flex justify-end">
            <Button size="sm" type="submit" loading={pending} disabled={!body.trim()}>
              Add note
            </Button>
          </div>
        </form>
      )}
      {notes.length === 0 ? (
        <EmptyState title="No notes yet" className="py-6" />
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className={cn("rounded-md border border-border p-3", n.pinned && "border-warning/40 bg-warning-soft/40")}>
              <p className="whitespace-pre-wrap break-words text-[13.5px]"><WithMentions text={n.body} team={team} /></p>
              <div className="mt-1.5 flex items-center justify-between text-[12px] text-muted-foreground">
                <span>
                  {n.authorName ?? "Someone"} · <TimeAgo date={n.createdAt} />
                </span>
                {canEdit && (
                  <span className="flex gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={n.pinned ? "Unpin" : "Pin"} onClick={() => run(() => pinNoteAction(n.id, !n.pinned, path), true)}>
                      {n.pinned ? <PinOff /> : <Pin />}
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Delete note" onClick={() => confirm("Delete this note?") && run(() => deleteNoteAction(n.id, path))}>
                      <Trash2 />
                    </Button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TasksPanel({
  entityType,
  entityId,
  path,
  tasks,
  members,
}: {
  entityType: Entity;
  entityId: string;
  path: string;
  tasks: { id: string; title: string; dueAt: string | null; completedAt: string | null; assigneeName: string | null; /** "every month" */ repeat: string | null }[];
  members: { userId: string; name: string }[];
}) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState("");
  const [every, setEvery] = useState<TaskEvery | "">("");
  const { run, pending } = useRun();
  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          run(async () => {
            const r = await createTaskAction({ title, dueAt: due ? new Date(due).toISOString() : null, assigneeId: assignee || null, entityType, entityId, repeat: (due && every) || null }, path);
            if (r.ok) {
              setTitle("");
              setDue("");
              setEvery("");
            }
            return r;
          });
        }}
        className="flex flex-wrap gap-2"
      >
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Follow up…" className="min-w-40 flex-1" aria-label="New task" />
        <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="w-52" aria-label="Due" />
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="h-9 rounded-md border border-border-strong bg-surface px-2 text-[13.5px]" aria-label="Assign to">
          <option value="">Me</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </select>
        {due && <RepeatSelect value={every} onChange={setEvery} className="w-auto" />}
        <Button type="submit" size="md" variant="secondary" loading={pending} disabled={!title.trim()}>
          <Plus /> Add
        </Button>
      </form>
      {tasks.length === 0 ? (
        <EmptyState title="No tasks" className="py-6" />
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {tasks.map((t) => {
            const overdue = !t.completedAt && t.dueAt && new Date(t.dueAt) < new Date();
            return (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2">
                <Checkbox checked={!!t.completedAt} onCheckedChange={(v) => run(() => setTaskDoneAction(t.id, v === true, path), true)} aria-label={`Mark ${t.title} done`} />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-[13.5px]", t.completedAt && "text-muted-foreground line-through")}>{t.title}</p>
                  <p className={cn("text-[12px] text-muted-foreground", overdue && "text-danger")}>
                    {t.assigneeName ?? "Unassigned"}
                    {t.dueAt && <>, due <TimeAgo date={t.dueAt} /></>}
                    {t.repeat && !t.completedAt && `, ${t.repeat}`}
                  </p>
                </div>
                {t.repeat && !t.completedAt && (
                  <Button variant="ghost" size="sm" aria-label={`Stop repeating: ${t.title}`} onClick={() => run(() => stopRepeatingAction(t.id, path))}>
                    Stop repeating
                  </Button>
                )}
                <Button variant="ghost" size="icon-sm" aria-label="Delete task" onClick={() => run(() => deleteTaskAction(t.id, path))}>
                  <Trash2 />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
