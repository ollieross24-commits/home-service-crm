"use client";
import Link from "next/link";
import { useState } from "react";
import { Check, Copy, KeyRound, ListChecks, Mail, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CopyField } from "@/app/(app)/settings/quote-form/copy-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { TimeAgo } from "@/components/ui/time-ago";
import { lessonsOf, type Section } from "@/lib/courses";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { addPersonAction, emailLinkAction, newLinkAction, removePersonAction } from "../actions";

export type Person = { id: string; name: string; email: string | null; prospectId: string | null; source: string; url: string | null; /** They stopped paying, so their link is off. */ ended: boolean; business: string | null; joinedAt: string; lastSeenAt: string | null; completedAt: string | null; done: number; lessons: { id: string; doneAt: string | null; score: number | null; tries: number }[] };
type Added = { id: string; name: string; url: string };

export function People({ courseId, live, people, total, sections, tz, canEdit, canEmail }: { courseId: string; live: boolean; people: Person[]; total: number; sections: Section[]; tz: string; canEdit: boolean; canEmail: boolean }) {
  const { pending, run } = useRun();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<Added | null>(null);
  const [v, setV] = useState({ name: "", email: "" });
  const [looking, setLooking] = useState<Person | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const lessons = lessonsOf(sections);
  const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Open the menu and try again."));
  const close = () => {
    setAdding(false);
    setAdded(null);
    setV({ name: "", email: "" });
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-muted-foreground">Each person has their own link, and it remembers how far they got.</p>
        {canEdit && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus /> Add someone
          </Button>
        )}
      </div>
      {people.length === 0 ? (
        <EmptyState title="Nobody yet" description="Add someone here, share the course's page, or put the course in a message. People show up as soon as they have a link." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Name</TH>
              <TH>Progress</TH>
              <TH className="max-sm:hidden">Last here</TH>
              <TH />
            </TR>
          </THead>
          <TBody>
            {people.map((p) => (
              <TR key={p.id}>
                <TD className="max-w-48 sm:max-w-72">
                  {p.prospectId ? (
                    <Link href={`/outbound/prospects/${p.prospectId}`} className="block truncate font-medium hover:underline">
                      {p.name}
                    </Link>
                  ) : (
                    <span className="block truncate font-medium">{p.name}</span>
                  )}
                  <span className="block truncate text-[12.5px] text-muted-foreground">{p.business ?? p.email ?? "No email"}</span>
                  {p.ended && <span className="block text-[12.5px] text-muted-foreground">Their place ended, so it&apos;s closed for them</span>}
                </TD>
                <TD className="w-full min-w-28">
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden className="h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-surface-2 max-sm:hidden">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${lessons.length ? (p.done / lessons.length) * 100 : 0}%` }} />
                    </span>
                    <span className="whitespace-nowrap text-[13px] tabular-nums text-muted-foreground">{p.completedAt ? `Finished ${formatInTz(p.completedAt, tz, "MMM d")}` : `${p.done} of ${lessons.length}`}</span>
                  </span>
                </TD>
                <TD className="whitespace-nowrap text-[13px] text-muted-foreground max-sm:hidden">{p.lastSeenAt ? <TimeAgo date={p.lastSeenAt} /> : "Not opened yet"}</TD>
                <TD className="text-right">
                  <Dropdown>
                    <DropdownTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`More for ${p.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownTrigger>
                    <DropdownContent>
                      <DropdownItem onSelect={() => setLooking(p)}>
                        <ListChecks /> See each lesson
                      </DropdownItem>
                      {canEdit && p.url && (
                        <DropdownItem onSelect={() => copy(p.url!)}>
                          <Copy /> Copy their link
                        </DropdownItem>
                      )}
                      {canEdit && p.url && p.email && canEmail && (
                        <DropdownItem onSelect={() => run(() => emailLinkAction(p.id))}>
                          <Mail /> Email their link
                        </DropdownItem>
                      )}
                      {canEdit && p.url && (
                        <DropdownItem onSelect={() => run(() => newLinkAction(p.id))}>
                          <KeyRound /> Make a new link
                        </DropdownItem>
                      )}
                      {canEdit && (
                        <DropdownItem onSelect={() => setRemoving(p)}>
                          <Trash2 /> Take out of the course
                        </DropdownItem>
                      )}
                    </DropdownContent>
                  </Dropdown>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > people.length && <p className="text-[13px] text-muted-foreground">Showing the {people.length} most recent of {total}.</p>}

      <Dialog open={adding} onOpenChange={(o) => (o ? setAdding(true) : close())}>
        <DialogContent size="sm" title={added ? `${added.name}'s link` : "Add someone"} description={added ? "It opens the course as them. Nothing has been sent yet." : "They get their own link to the course."}>
          {added ? (
            <>
              <DialogBody className="space-y-3">
                <CopyField label="Their link" value={added.url} />
                {!live && <Alert tone="warning">The course is off, so the link opens nothing until you turn it on.</Alert>}
              </DialogBody>
              <DialogFooter>
                {canEmail && live && v.email && (
                  <Button variant="secondary" loading={pending} onClick={() => run(() => emailLinkAction(added.id), close)}>
                    <Mail /> Email it to them
                  </Button>
                )}
                <Button onClick={close}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(() => addPersonAction({ courseId, ...v }), (r) => setAdded(r.data as Added));
              }}
            >
              <DialogBody className="space-y-4">
                <Field label="Name" htmlFor="cp-name">
                  <Input id="cp-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={80} autoFocus />
                </Field>
                <Field label="Email" htmlFor="cp-email" hint="If this is a prospect's email, the course shows on their record too.">
                  <Input id="cp-email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} maxLength={200} />
                </Field>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={close}>
                  Cancel
                </Button>
                <Button type="submit" loading={pending} disabled={!v.name.trim() && !v.email.trim()}>
                  Add
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!looking} onOpenChange={(o) => !o && setLooking(null)}>
        <DialogContent size="md" title={looking?.name ?? ""} description={looking ? `Joined ${formatInTz(looking.joinedAt, tz, "MMMM d, yyyy")}. ${looking.done} of ${lessons.length} lessons done.` : undefined}>
          <DialogBody>
            <ol className="divide-y divide-border">
              {lessons.map((l) => {
                const g = looking?.lessons.find((x) => x.id === l.id);
                return (
                  <li key={l.id} className="flex items-baseline justify-between gap-4 py-2.5 text-[13.5px]">
                    <span className="min-w-0 break-words">{l.title}</span>
                    <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-muted-foreground">
                      {g?.score !== null && g?.score !== undefined && <span>Quiz {g.score}%{g.tries > 1 ? `, ${g.tries} tries` : ""}</span>}
                      {g?.doneAt ? (
                        <>
                          <Check className="size-4 self-center text-success" aria-label="Done" /> {formatInTz(g.doneAt, tz, "MMM d")}
                        </>
                      ) : (
                        !g && "Not done"
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          </DialogBody>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent size="sm" title={`Take ${removing?.name ?? "them"} out?`} description={removing?.url ? "Their link stops working and their progress is deleted. Posts they wrote stay, without their name." : "Their progress is deleted. While the course is shown to clients, they can open it again and start over. Posts they wrote stay, without their name."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => removePersonAction(removing!.id), () => setRemoving(null))}>
              Take out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
