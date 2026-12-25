"use client";
import { useState } from "react";
import Link from "next/link";
import { Copy, FileText, Mail, MessageSquare, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { UploadButton } from "@/components/crm/file-upload";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/misc";
import { batchWords, type Batches } from "@/lib/batches";
import { formatInTz } from "@/lib/dates";
import type { EmailLook } from "@/lib/outbound-email";
import { MESSAGE_STATUS } from "@/lib/outbound-messages";
import { ENOUGH_VIEWS, verdict } from "@/lib/split-test";
import { LINK_TYPES } from "@/lib/shared-files";
import { useRun } from "@/lib/use-run";
import { cancelBulkAction, deleteLinkAction, saveLinkAction } from "../message-actions";
import { LookDialog } from "./look-dialog";
import { SavedCard, type SavedDetail } from "./saved-card";

type Bulk = { answered: number; answeredB: number; subjectB: string | null; sentB: number; openedB: number; clickedB: number; id: string; name: string; channel: string; subject: string | null; body: string; sendAt: string; batches: Batches | null; /** Of those still waiting. */ nextAt: string | null; lastAt: string | null; canceledAt: string | null; waiting: number; sent: number; problems: number; opened: number; clicked: number; failed: number; skipped: number };
type Person = { variant: string | null; id: string; prospectId: string; company: string; status: string; problem: string | null; problemNote: string | null; error: string | null; sendAt: string; opened: boolean; clicked: boolean; answered: boolean };
type TLink = { /** Set when it opens a file instead of an address. */ fileId: string | null; fileName: string | null; id: string; name: string; key: string; url: string; code: string; tag: string | null; clicks: number };

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");

export function MessagesView({ bulk, people, links, tags, openId, base, tz, canEdit, look, saved }: { saved: SavedDetail[]; look: { look: EmailLook; hasLogo: boolean }; bulk: Bulk[]; people: Person[]; links: TLink[]; tags: string[]; openId: string | null; base: string; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [looks, setLooks] = useState(false);
  const [link, setLink] = useState<(Omit<TLink, "id" | "key" | "code" | "clicks"> & { id?: string }) | null>(null);
  return (
    <div className="space-y-4">
      {looks && <LookDialog {...look} onClose={() => setLooks(false)} />}
      <Card>
        <CardHeader
          title="Sent to many"
          actions={
            canEdit ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => setLooks(true)}>
                  How emails look
                </Button>
                <Link href="/outbound/prospects" className={buttonVariants({ size: "sm", variant: "secondary" })}>
                  Choose prospects
                </Link>
              </>
            ) : undefined
          }
        />
        {bulk.length === 0 ? (
          <EmptyState title="Nothing sent yet" description="Tick prospects on the Prospects page, or open a smart list and select everyone, then pick Send an email or text." />
        ) : (
          <ul className="divide-y divide-border">
            {bulk.map((b) => {
              const Icon = b.channel === "email" ? Mail : MessageSquare;
              const state = b.waiting ? (new Date(b.sendAt) > new Date() ? "Scheduled" : "Sending") : b.canceledAt ? "Stopped" : "Done";
              const open = b.id === openId;
              return (
                <li key={b.id}>
                  <Link href={open ? "/outbound/messages" : `/outbound/messages?open=${b.id}`} scroll={false} aria-expanded={open} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-surface-2/50">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={b.channel === "email" ? "Email" : "Text"} />
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="block truncate text-[13.5px] font-medium">{b.name}</span>
                      <span className="block text-[12.5px] text-muted-foreground">{formatInTz(b.sendAt, tz, "EEE MMM d, h:mm a")}{b.batches && b.nextAt && new Date(b.sendAt) <= new Date() ? `, next batch ${formatInTz(b.nextAt, tz, "EEE h:mm a")}` : ""}</span>
                    </span>
                    <span className="flex flex-wrap gap-x-4 text-[13px] tabular-nums max-sm:pl-8">
                      <span>{b.sent} sent</span>
                      {b.channel === "email" && <span>{pct(b.opened, b.sent)} opened</span>}
                      <span>{pct(b.clicked, b.sent)} tapped</span>
                      {b.answered > 0 && <span>{b.answered} answered</span>}
                      {b.problems > 0 && <span className="text-danger">{b.problems} came back</span>}
                      {b.failed > 0 && <span className="text-danger">{b.failed} didn&apos;t send</span>}
                    </span>
                    <Badge tone={state === "Done" ? "success" : state === "Stopped" ? "neutral" : "primary"}>{b.waiting ? `${state}, ${b.waiting} left` : state}</Badge>
                  </Link>
                  {open && (
                    <div className="space-y-3 border-t border-border bg-surface-2/40 px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 max-w-prose text-[13.5px]">
                          {b.subject && !b.subjectB && <p className="font-medium">{b.subject}</p>}
                          <p className="whitespace-pre-wrap break-words">{b.body}</p>
                          {b.batches && (
                            <p className="mt-2 text-[12.5px] text-muted-foreground">
                              {batchWords(b.batches)}.{b.lastAt ? ` The last ones go ${formatInTz(b.lastAt, tz, "EEE MMM d, h:mm a")}.` : ""}
                            </p>
                          )}
                        </div>
                        {canEdit && b.waiting > 0 && (
                          <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => cancelBulkAction(b.id))}>
                            Stop the rest
                          </Button>
                        )}
                      </div>
                      {b.subjectB && <Subjects b={b} />}
                      <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-[13.5px]">
                        {people.map((p) => (
                          <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                            <Link href={`/outbound/prospects/${p.prospectId}`} className="min-w-24 flex-1 truncate hover:underline">
                              {p.company}
                            </Link>
                            {p.variant && <span className="text-[12.5px] text-muted-foreground">Subject {p.variant.toUpperCase()}</span>}
                            {p.status === "scheduled" && b.batches && <span className="whitespace-nowrap text-[12.5px] text-muted-foreground">{formatInTz(p.sendAt, tz, "EEE MMM d, h:mm a")}</span>}
                            {(p.error ?? p.problemNote) && <span className="truncate text-[12.5px] text-muted-foreground">{p.error ?? p.problemNote}</span>}
                            <Badge tone={p.problem ? "danger" : p.answered || p.clicked ? "success" : MESSAGE_STATUS[p.status]?.tone ?? "neutral"}>{p.problem ? (p.problem === "spam" ? "Marked as spam" : "Came back") : p.answered ? "Answered" : p.clicked ? "Tapped" : p.opened ? "Opened" : MESSAGE_STATUS[p.status]?.label ?? p.status}</Badge>
                          </li>
                        ))}
                      </ul>
                      {b.channel === "email" && <p className="text-[12.5px] text-muted-foreground">Some mail apps open every email by themselves, so trust taps more than opens.</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Trigger links"
          description="Put one in a message to see who tapped it, tag them, or start a workflow."
          actions={
            canEdit ? (
              <Button size="sm" variant="secondary" onClick={() => setLink({ name: "", url: "", tag: "", fileId: null, fileName: null })}>
                <Plus /> New link
              </Button>
            ) : undefined
          }
        />
        {links.length === 0 ? (
          <CardBody className="text-[13.5px] text-muted-foreground">No links yet. Try one for your price list, as a web page or a PDF.</CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {links.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-[13.5px]">
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block font-medium">{l.name}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {l.fileId ? `Opens ${l.fileName}` : l.url || "Its file is gone. Edit it to choose another."}
                    {l.tag ? `, tags them ${l.tag}` : ""}
                  </span>
                </span>
                <span className="tabular-nums">
                  {l.clicks} {l.clicks === 1 ? "tap" : "taps"}
                </span>
                <span className="flex gap-1">
                  <Button size="icon-sm" variant="ghost" aria-label={`Copy ${l.name}`} onClick={() => void navigator.clipboard.writeText(`${base}/go/${l.code}`).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Select the address instead."))}>
                    <Copy />
                  </Button>
                  {canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => setLink({ id: l.id, name: l.name, url: l.url, tag: l.tag, fileId: l.fileId, fileName: l.fileName })}>
                      Edit
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SavedCard saved={saved} canEdit={canEdit} />

      <Dialog open={!!link} onOpenChange={(o) => !o && setLink(null)}>
        {link && (
          <DialogContent size="sm" title={link.id ? "Edit link" : "New trigger link"}>
            <DialogBody>
              <Field label="Name" htmlFor="tl-name" required>
                <Input id="tl-name" value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} placeholder="Price list" maxLength={60} />
              </Field>
              {link.fileId ? (
                <div className="space-y-1.5">
                  <p className="text-[13px] font-medium">The file it opens</p>
                  <div className="flex items-center gap-2 rounded-lg border border-border py-1.5 pl-3 pr-1.5 text-[13.5px]">
                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{link.fileName}</span>
                    <Button size="icon-sm" variant="ghost" aria-label="Take the file off" onClick={() => setLink({ ...link, fileId: null, fileName: null })}>
                      <X />
                    </Button>
                  </div>
                  <p className="text-[12.5px] text-muted-foreground">Anyone with the link can open it. Deleting the link closes it.</p>
                </div>
              ) : (
                <>
                  <Field label="Where it goes" htmlFor="tl-url" required>
                    <Input id="tl-url" inputMode="url" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="yoursite.com/prices" />
                  </Field>
                  <UploadButton kind="document" entityType="outbound_link" label="Open a file instead" accept={LINK_TYPES} multiple={false} size="sm" onUploaded={([f]) => setLink((l) => l && { ...l, fileId: f.id, fileName: f.name })} />
                </>
              )}
              <Field label="Tag whoever taps it" htmlFor="tl-tag" hint="Optional.">
                <Input id="tl-tag" list="tl-tags" value={link.tag ?? ""} onChange={(e) => setLink({ ...link, tag: e.target.value })} maxLength={40} />
              </Field>
              <datalist id="tl-tags">
                {tags.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </DialogBody>
            <DialogFooter>
              {link.id && (
                <Button variant="danger-ghost" className="mr-auto" disabled={pending} onClick={() => confirm("Delete this link? Messages already sent will lead nowhere.") && run(() => deleteLinkAction(link.id!), () => setLink(null))}>
                  Delete
                </Button>
              )}
              <Button variant="secondary" onClick={() => setLink(null)}>
                Cancel
              </Button>
              <Button loading={pending} disabled={!link.name.trim() || !(link.fileId || link.url.trim())} onClick={() => run(() => saveLinkAction({ id: link.id, name: link.name, url: link.fileId ? "" : link.url, fileId: link.fileId, tag: link.tag ?? "" }), () => setLink(null))}>
                Save link
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

/** Two subjects side by side, and whether one really gets opened more. */
function Subjects({ b }: { b: Bulk }) {
  const rows = [
    { side: "A", subject: b.subject, sent: b.sent - b.sentB, opened: b.opened - b.openedB, clicked: b.clicked - b.clickedB, answered: b.answered - b.answeredB },
    { side: "B", subject: b.subjectB, sent: b.sentB, opened: b.openedB, clicked: b.clickedB, answered: b.answeredB },
  ];
  const v = verdict({ views: rows[0].sent, sent: rows[0].opened }, { views: rows[1].sent, sent: rows[1].opened });
  return (
    <div className="space-y-2 text-[13.5px]">
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full">
          <thead className="text-left text-[12.5px] text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="px-2.5 py-2 font-normal sm:px-3">Subject</th>
              <th scope="col" className="px-2 py-2 text-right sm:px-3 font-normal">Sent</th>
              <th scope="col" className="px-2 py-2 text-right sm:px-3 font-normal">Opened</th>
              <th scope="col" className="px-2 py-2 text-right sm:px-3 font-normal">Tapped</th>
              {b.answered > 0 && <th scope="col" className="px-2 py-2 text-right sm:px-3 font-normal">Answered</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {rows.map((r) => (
              <tr key={r.side}>
                <th scope="row" className="px-2.5 py-2 sm:px-3 text-left font-medium">
                  {r.side}. {r.subject}
                </th>
                <td className="px-2 py-2 text-right sm:px-3">{r.sent}</td>
                <td className="px-2 py-2 text-right sm:px-3">{pct(r.opened, r.sent)}</td>
                <td className="px-2 py-2 text-right sm:px-3">{pct(r.clicked, r.sent)}</td>
                {b.answered > 0 && <td className="px-2 py-2 text-right sm:px-3">{pct(r.answered, r.sent)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>{v === "early" ? `Too early to say. It takes about ${ENOUGH_VIEWS} emails with each subject.` : v === "even" ? "No clear winner. The difference could be luck." : `Subject ${v.toUpperCase()} gets opened more, and that's unlikely to be luck.`}</p>
    </div>
  );
}
